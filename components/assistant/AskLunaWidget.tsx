"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Loader2,
  Mic,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { useLocale } from '@/components/LocaleProvider';
import { useMicCoordinator } from '@/components/MicCoordinatorProvider';
import { useOnlineStatus } from '@/lib/use-online-status';
import {
  fileExtensionForAudioMime,
  PREFERRED_RECORDER_MIME_TYPES,
} from '@/lib/voice-intake';
import {
  parseAssistantAskResponse,
  parseTtsAudioResponse,
  parseVoiceTranscribeResponse,
} from '@/lib/assistant-client';
import {
  answerGuestLocalTicketQuestion,
  buildTicketContextSummary,
  type TicketAssistantRef,
} from '@/lib/assistant-engine';
import type { TicketRecord } from '@/lib/types';

export interface AskLunaWidgetProps {
  ticket: TicketRecord;
  shopTimezone: string;
  isOfflineReadOnly?: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  provenance?: string;
  ticketRef?: TicketAssistantRef;
  notice?: string;
}

const MAX_STORED_MESSAGES = 12; // 6 turns per ticket
const MAX_PTT_SECONDS = 25;

function pickRecorderMime(): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return null;
  if (typeof MediaRecorder.isTypeSupported !== 'function') return 'audio/webm';
  for (const candidate of PREFERRED_RECORDER_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return null;
}

function makeMsgId(): string {
  return `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function AskLunaWidget({
  ticket,
  shopTimezone,
  isOfflineReadOnly = false,
}: AskLunaWidgetProps) {
  const { status, isGuest, firebaseUser, shop, signInFromGuestToKeepTickets } = useAuth();
  const { locale, t } = useLocale();
  const { activeMicOwner, acquireMic, releaseMic } = useMicCoordinator();
  const isOnline = useOnlineStatus();

  const isSignedInOwner = Boolean(
    !isGuest && status === 'signed-in' && firebaseUser?.uid && shop
  );
  const isGuestMode = Boolean(isGuest && !isSignedInOwner && shop);
  const effectiveOnline = isOnline && !isOfflineReadOnly;

  const [open, setOpen] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [revisionChangedRev, setRevisionChangedRev] = useState<number | null>(null);

  // Voice push-to-talk & Gemini TTS playback state
  const [pttState, setPttState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [audioState, setAudioState] = useState<{
    messageId: string | null;
    status: 'idle' | 'loading' | 'playing';
  }>({ messageId: null, status: 'idle' });

  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pttTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const [trackedScope, setTrackedScope] = useState<{
    ticketId: string;
    rev: number;
    updatedAt: string;
  }>({
    ticketId: ticket.ticketId,
    rev: ticket.latestRevisionNumber,
    updatedAt: ticket.updatedAt,
  });

  // React-idiomatic state reset on ticketId switch or in-place revision update
  if (trackedScope.ticketId !== ticket.ticketId) {
    setTrackedScope({
      ticketId: ticket.ticketId,
      rev: ticket.latestRevisionNumber,
      updatedAt: ticket.updatedAt,
    });
    setMessages([]);
    setInput('');
    setAsking(false);
    setPttState('idle');
    setErrorBanner(null);
    setRevisionChangedRev(null);
    setAudioState({ messageId: null, status: 'idle' });
  } else if (
    trackedScope.rev !== ticket.latestRevisionNumber ||
    trackedScope.updatedAt !== ticket.updatedAt
  ) {
    setTrackedScope({
      ticketId: ticket.ticketId,
      rev: ticket.latestRevisionNumber,
      updatedAt: ticket.updatedAt,
    });
    if (messages.length > 0) {
      setRevisionChangedRev(ticket.latestRevisionNumber);
    }
  }

  const ticketSummary = useMemo(
    () => buildTicketContextSummary(ticket, shopTimezone, locale),
    [ticket, shopTimezone, locale]
  );

  const stopAudioHardwareOnly = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
        audioElRef.current.src = '';
      } catch {
        // Ignore audio teardown errors
      }
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      try {
        URL.revokeObjectURL(audioUrlRef.current);
      } catch {
        // Ignore revoke errors
      }
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors
      }
    }
  }, []);

  const stopAudioPlayback = useCallback(() => {
    stopAudioHardwareOnly();
    setAudioState({ messageId: null, status: 'idle' });
  }, [stopAudioHardwareOnly]);

  const stopPttHardware = useCallback(() => {
    if (pttTimerRef.current) {
      clearTimeout(pttTimerRef.current);
      pttTimerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state === 'recording') {
      try {
        rec.onstop = null;
        rec.onerror = null;
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
    chunksRef.current = [];
    releaseMic('ask-luna');
  }, [releaseMic]);

  // Cleanup hardware & in-flight requests on unmount or ticketId change
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      askAbortRef.current?.abort();
      askAbortRef.current = null;
      stopAudioHardwareOnly();
      stopPttHardware();
    };
  }, [ticket.ticketId, stopAudioHardwareOnly, stopPttHardware]);

  // Escape key & focus management when panel opens
  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        stopAudioPlayback();
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, stopAudioPlayback]);

  // Auto-scroll chat log when messages update
  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, asking, open]);

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || asking) return;

      setErrorBanner(null);
      setRevisionChangedRev(null);
      stopAudioPlayback();
      setInput('');

      const userMsg: ChatMessage = {
        id: makeMsgId(),
        role: 'user',
        text: question,
      };

      // Guest mode: safe local-only deterministic checks on this opened local/sample ticket (ZERO cloud calls)
      if (isGuestMode) {
        const localReply = answerGuestLocalTicketQuestion({
          question,
          ticket,
          timezone: shopTimezone,
          locale,
        });
        const assistantMsg: ChatMessage = {
          id: makeMsgId(),
          role: 'assistant',
          text: localReply.answer,
          provenance: localReply.provenance,
          ticketRef: localReply.ticketRef,
        };
        setMessages((prev) => [...prev, userMsg, assistantMsg].slice(-MAX_STORED_MESSAGES));
        return;
      }

      if (!isSignedInOwner || !firebaseUser || !shop) return;
      if (!effectiveOnline) {
        setErrorBanner(t('assistant.offlineNotice'));
        return;
      }

      const priorHistory = messages.slice(-6).map((m) => ({
        role: m.role,
        text: m.text.slice(0, 300),
      }));

      setMessages((prev) => [...prev, userMsg].slice(-MAX_STORED_MESSAGES));
      setAsking(true);

      askAbortRef.current?.abort();
      const controller = new AbortController();
      askAbortRef.current = controller;
      const activeTicketId = ticket.ticketId;

      try {
        const sendAsk = async (forceRefresh: boolean) => {
          const idToken = await firebaseUser.getIdToken(forceRefresh);
          return fetch('/api/assistant/ask', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              question,
              ticketId: activeTicketId,
              ticketNumber: ticket.ticketNumber,
              uiLocale: locale,
              shopTimezone,
              history: priorHistory,
            }),
          });
        };

        let res = await sendAsk(false);
        if (res.status === 401) {
          res = await sendAsk(true);
        }

        const parsed = await parseAssistantAskResponse(res, locale);
        if (!parsed.ok) {
          throw new Error(parsed.message);
        }

        if (!mountedRef.current || controller.signal.aborted) return;

        const data = parsed.data;
        const assistantMsg: ChatMessage = {
          id: makeMsgId(),
          role: 'assistant',
          text: data.answer,
          provenance: data.provenance,
          ticketRef: data.ticketRef,
          notice: data.notice,
        };

        setMessages((prev) => [...prev, assistantMsg].slice(-MAX_STORED_MESSAGES));
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!mountedRef.current) return;
        setErrorBanner(
          err instanceof Error && err.message ? err.message : t('assistant.errorGeneric')
        );
      } finally {
        if (mountedRef.current && askAbortRef.current === controller) {
          askAbortRef.current = null;
          setAsking(false);
        }
      }
    },
    [
      asking,
      stopAudioPlayback,
      isGuestMode,
      ticket,
      shopTimezone,
      locale,
      isSignedInOwner,
      firebaseUser,
      shop,
      effectiveOnline,
      t,
      messages,
    ]
  );

  const transcribeAndAsk = useCallback(
    async (blob: Blob, mimeType: string) => {
      if (isGuest || !isSignedInOwner || !firebaseUser) return;
      setPttState('transcribing');
      setErrorBanner(null);

      try {
        const sendTranscribe = async (forceRefresh: boolean) => {
          const idToken = await firebaseUser.getIdToken(forceRefresh);
          const formData = new FormData();
          const ext = fileExtensionForAudioMime(mimeType);
          formData.append('file', blob, `ask-luna.${ext}`);
          formData.append('languageCode', 'unknown');

          return fetch('/api/voice/transcribe', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: formData,
          });
        };

        let res = await sendTranscribe(false);
        if (res.status === 401) {
          res = await sendTranscribe(true);
        }
        const parsed = await parseVoiceTranscribeResponse(res, locale);
        if (!parsed.ok) {
          throw new Error(parsed.message);
        }
        if (!mountedRef.current) return;
        setPttState('idle');
        await submitQuestion(parsed.transcript);
      } catch (err) {
        if (!mountedRef.current) return;
        setPttState('idle');
        setErrorBanner(
          err instanceof Error && err.message ? err.message : t('assistant.errorGeneric')
        );
      }
    },
    [isGuest, isSignedInOwner, firebaseUser, locale, submitQuestion, t]
  );

  const handleTogglePtt = async () => {
    if (isGuestMode) return;
    if (!effectiveOnline) {
      setErrorBanner(t('assistant.offlineNotice'));
      return;
    }

    if (pttState === 'recording') {
      const rec = recorderRef.current;
      if (rec && rec.state === 'recording') {
        rec.stop();
      } else {
        stopPttHardware();
        setPttState('idle');
      }
      return;
    }

    if (pttState === 'transcribing' || asking) return;

    if (activeMicOwner !== null && activeMicOwner !== 'ask-luna') {
      setErrorBanner(t('assistant.pttMicBusy'));
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setErrorBanner(t('assistant.pttMicUnavailable'));
      return;
    }

    if (!acquireMic('ask-luna')) {
      setErrorBanner(t('assistant.pttMicBusy'));
      return;
    }

    setErrorBanner(null);
    stopAudioPlayback();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        releaseMic('ask-luna');
        return;
      }

      streamRef.current = stream;
      const mimeType = pickRecorderMime() || 'audio/webm';
      const recorder =
        typeof MediaRecorder.isTypeSupported === 'function' &&
        MediaRecorder.isTypeSupported(mimeType)
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType;
        const blob = new Blob(chunksRef.current, { type: finalMime });
        stopPttHardware();
        if (blob.size > 0) {
          void transcribeAndAsk(blob, finalMime);
        } else {
          setPttState('idle');
        }
      };

      recorder.onerror = () => {
        stopPttHardware();
        if (mountedRef.current) {
          setPttState('idle');
          setErrorBanner(t('assistant.pttMicUnavailable'));
        }
      };

      recorder.start();
      setPttState('recording');

      pttTimerRef.current = setTimeout(() => {
        if (recorderRef.current && recorderRef.current.state === 'recording') {
          recorderRef.current.stop();
        }
      }, MAX_PTT_SECONDS * 1000);
    } catch {
      stopPttHardware();
      setPttState('idle');
      setErrorBanner(t('assistant.pttMicUnavailable'));
    }
  };

  /**
   * User-initiated audio playback via authenticated Gemini TTS (`gemini-3.8-flash-tts`).
   * Never autoplays; revokes object URLs and aborts cleanly on stop/switch/unmount.
   */
  const handleToggleListen = useCallback(
    async (msg: ChatMessage) => {
      if (!isSignedInOwner || !firebaseUser) return;

      if (audioState.messageId === msg.id && audioState.status !== 'idle') {
        stopAudioPlayback();
        return;
      }

      if (!effectiveOnline) {
        setErrorBanner(t('assistant.offlineNotice'));
        return;
      }

      stopAudioPlayback();
      setErrorBanner(null);

      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setAudioState({ messageId: msg.id, status: 'loading' });

      try {
        const sendTts = async (forceRefresh: boolean) => {
          const idToken = await firebaseUser.getIdToken(forceRefresh);
          return fetch('/api/assistant/tts', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
            headers: {
              Accept: 'audio/wav, application/json',
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              text: msg.text.slice(0, 500),
              locale,
            }),
          });
        };

        let res = await sendTts(false);
        if (res.status === 401) {
          res = await sendTts(true);
        }

        const parsed = await parseTtsAudioResponse(res, locale);
        if (!parsed.ok) {
          throw new Error(parsed.message);
        }

        if (!mountedRef.current || controller.signal.aborted) return;

        const objectUrl = URL.createObjectURL(parsed.blob);
        audioUrlRef.current = objectUrl;
        const audio = new Audio(objectUrl);
        audioElRef.current = audio;

        audio.onended = () => {
          if (mountedRef.current) {
            stopAudioPlayback();
          }
        };
        audio.onerror = () => {
          if (mountedRef.current) {
            stopAudioPlayback();
            setErrorBanner(
              locale === 'ta-IN'
                ? 'உலாவியில் இந்தக் குரல் ஒலியை இயக்க முடியவில்லை.'
                : 'Could not play the audio clip in this browser.'
            );
          }
        };

        setAudioState({ messageId: msg.id, status: 'playing' });
        await audio.play();
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!mountedRef.current) return;
        stopAudioPlayback();
        setErrorBanner(
          err instanceof Error && err.message
            ? err.message
            : locale === 'ta-IN'
              ? 'குரல் ஒலியை உருவாக்க முடியவில்லை.'
              : 'Could not generate audio playback right now.'
        );
      }
    },
    [
      isSignedInOwner,
      firebaseUser,
      audioState.messageId,
      audioState.status,
      stopAudioPlayback,
      effectiveOnline,
      t,
      locale,
    ]
  );

  const handleClearChat = () => {
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    stopAudioPlayback();
    setMessages([]);
    setErrorBanner(null);
    setRevisionChangedRev(null);
  };

  const suggestedPrompts = useMemo(
    () => [
      t('assistant.promptHowConfirm'),
      t('assistant.promptBlouses'),
      t('assistant.promptDueToday'),
      t('assistant.promptClarification'),
    ],
    [t]
  );

  if (!isSignedInOwner && !isGuestMode) {
    return null;
  }

  const micLockedByOther = activeMicOwner !== null && activeMicOwner !== 'ask-luna';

  return (
    <>
      {/* Inline, accessible compact ticket assistant strip (never overlaps mobile ticket actions) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border-[1.5px] border-[var(--fx-ink)]/85 bg-[var(--fx-cream-card)] px-4 py-3 fx-editorial-shadow-xs">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--fx-ink)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--fx-ink)]" aria-hidden="true" />
              <span>{t('assistant.title')}</span>
            </span>
            <span className="rounded-[5px] border border-[var(--fx-ink)]/25 bg-[var(--fx-cream)] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--fx-ink)]">
              {ticket.ticketNumber} · Rev #{ticket.latestRevisionNumber}
            </span>
            {isGuestMode && (
              <span className="rounded-[5px] border border-[var(--fx-ink)]/30 bg-[var(--fx-gold)]/45 px-1.5 py-0.5 text-[10px] font-bold text-[var(--fx-ink)]">
                {t('assistant.guestBadge')}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-[var(--fx-ink-muted)]">
            {ticketSummary.garment} · {ticketSummary.measurementDisplay} · {t('assistant.summaryDue')}:{' '}
            <strong className="font-semibold text-[var(--fx-ink)]">
              {ticketSummary.dueDateDisplay}
            </strong>
          </p>
        </div>

        <button
          ref={launcherRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-label={t('assistant.launcherAria')}
          className="fx-focus inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-xs sm:text-sm font-bold text-[var(--fx-cream)] transition-transform duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--fx-gold)]" aria-hidden="true" />
          <span className="whitespace-nowrap">{t('assistant.launcherLabel')}</span>
        </button>
      </div>

      {/* Responsive ticket-scoped drawer: docked right panel on desktop, safe-area sheet on mobile */}
      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={() => {
              stopAudioPlayback();
              setOpen(false);
              launcherRef.current?.focus();
            }}
            className="fixed inset-0 z-40 bg-black/35 sm:hidden"
          />

          <aside
            role="dialog"
            aria-modal="false"
            aria-labelledby="ask-luna-heading"
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[80dvh] flex-col rounded-t-[16px] border-t-[1.5px] border-x-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] pb-[env(safe-area-inset-bottom)] fx-editorial-shadow sm:inset-x-auto sm:right-5 sm:bottom-5 sm:h-[min(640px,calc(100dvh-5.5rem))] sm:w-[416px] sm:max-w-[calc(100vw-2.5rem)] sm:rounded-[14px] sm:border-[1.5px] sm:pb-0"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-4 py-3 rounded-t-[14px]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                  <h2
                    id="ask-luna-heading"
                    className="text-sm font-extrabold tracking-[-0.01em] text-[var(--fx-ink)] truncate"
                  >
                    {t('assistant.title')}
                  </h2>
                </div>
                <p className="text-[11px] font-semibold tabular-nums text-[var(--fx-ink-muted)] truncate">
                  {t('assistant.subtitle', {
                    ticketNumber: ticket.ticketNumber,
                    rev: String(ticket.latestRevisionNumber),
                  })}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearChat}
                    title={t('assistant.clearChat')}
                    aria-label={t('assistant.clearChat')}
                    className="fx-focus inline-flex h-9 w-9 items-center justify-center rounded-[7px] text-[var(--fx-ink-muted)] hover:bg-[var(--fx-cream-card)] hover:text-[var(--fx-ink)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopAudioPlayback();
                    setOpen(false);
                    launcherRef.current?.focus();
                  }}
                  aria-label={t('assistant.closeAria')}
                  className="fx-focus inline-flex h-9 w-9 items-center justify-center rounded-[7px] text-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Guest mode honest local-only banner (zero cloud calls) */}
            {isGuestMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--fx-ink-line)] bg-[var(--fx-gold)]/20 px-4 py-2.5 text-xs">
                <p className="min-w-0 flex-1 leading-snug text-[var(--fx-ink)]">
                  <strong className="font-extrabold">{t('assistant.guestTitle')}:</strong>{' '}
                  {t('assistant.guestBody')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void signInFromGuestToKeepTickets();
                  }}
                  className="fx-focus inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-[7px] border border-[var(--fx-ink)] bg-[var(--fx-ink)] px-2.5 py-1 text-[11px] font-bold text-[var(--fx-cream)] hover:bg-[#2A2724]"
                >
                  <span>{t('assistant.guestCta')}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Offline banner for signed-in users */}
            {!isGuestMode && !effectiveOnline && (
              <div
                role="status"
                className="flex items-start gap-2 border-b border-[var(--fx-ink-line)] bg-[var(--fx-gold)]/25 px-4 py-2.5 text-xs font-semibold text-[var(--fx-ink)]"
              >
                <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('assistant.offlineNotice')}</span>
              </div>
            )}

            {/* Revision updated notice */}
            {revisionChangedRev !== null && (
              <div
                role="status"
                className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-lilac)]/45 px-4 py-2 text-[11px] font-bold text-[var(--fx-ink)]"
              >
                {t('assistant.revisionChangedNotice', { rev: String(revisionChangedRev) })}
              </div>
            )}

            {/* Contextual live ticket summary (always grounded in the currently opened ticket) */}
            <div className="border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]/75 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setSummaryExpanded((prev) => !prev)}
                aria-expanded={summaryExpanded}
                className="fx-focus flex w-full items-center justify-between gap-2 text-left text-xs font-extrabold text-[var(--fx-ink)]"
              >
                <span>
                  {t('assistant.summaryHeading')} ·{' '}
                  <span className="font-mono">{ticketSummary.ticketNumber}</span>
                </span>
                {summaryExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                )}
              </button>

              {summaryExpanded && (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] leading-snug">
                  <div>
                    <dt className="font-semibold text-[var(--fx-ink-muted)]">
                      {t('assistant.summaryGarment')}
                    </dt>
                    <dd className="font-bold text-[var(--fx-ink)] break-words">
                      {ticketSummary.garment}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[var(--fx-ink-muted)]">
                      {t('assistant.summaryStatus')}
                    </dt>
                    <dd className="font-bold text-[var(--fx-ink)]">
                      {ticketSummary.statusLabel} ({ticketSummary.revisionLabel})
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[var(--fx-ink-muted)]">
                      {t('assistant.summaryWork')}
                    </dt>
                    <dd className="font-semibold text-[var(--fx-ink)] break-words">
                      {ticketSummary.requestedWork}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[var(--fx-ink-muted)]">
                      {t('assistant.summaryMeasurements')}
                    </dt>
                    <dd className="font-bold text-[var(--fx-ink)]">
                      {ticketSummary.measurementDisplay}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[var(--fx-ink-muted)]">
                      {t('assistant.summaryDue')}
                    </dt>
                    <dd className="font-semibold text-[var(--fx-ink)]">
                      {ticketSummary.dueDateDisplay}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[var(--fx-ink-muted)]">
                      {t('assistant.summaryMethod')}
                    </dt>
                    <dd className="font-semibold text-[var(--fx-ink)] break-words">
                      {ticketSummary.methodDisplay}
                    </dd>
                  </div>
                  {(ticketSummary.importantNotes || ticketSummary.preservedPhrases.length > 0) && (
                    <div className="col-span-2 pt-1 border-t border-[var(--fx-ink-line)]/60">
                      <dt className="font-semibold text-[var(--fx-ink-muted)]">
                        {t('assistant.summaryNotes')}
                      </dt>
                      <dd className="font-semibold text-[var(--fx-ink)] break-words">
                        {[
                          ticketSummary.importantNotes,
                          ticketSummary.preservedPhrases.length > 0
                            ? `“${ticketSummary.preservedPhrases.join('”, “')}”`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                  )}
                  {ticketSummary.updatedAtDisplay && (
                    <div className="col-span-2 text-[10px] font-medium text-[var(--fx-ink-muted)]">
                      {t('assistant.summaryUpdated', { time: ticketSummary.updatedAtDisplay })}
                    </div>
                  )}
                </dl>
              )}
            </div>

            {/* Chat body */}
            <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
              {messages.length === 0 ? (
                <div className="space-y-3">
                  <div className="rounded-[10px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream)] p-3">
                    <p className="text-sm font-bold text-[var(--fx-ink)]">
                      {t('assistant.welcomeTitle', { ticketNumber: ticket.ticketNumber })}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--fx-ink-muted)]">
                      {t('assistant.welcomeBody')}
                    </p>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {suggestedPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={(!isGuestMode && !effectiveOnline) || asking}
                        onClick={() => void submitQuestion(prompt)}
                        className="fx-focus flex min-h-[38px] w-full items-center justify-between gap-2 rounded-[8px] border border-[var(--fx-ink)]/25 bg-[var(--fx-cream-card)] px-3 py-2 text-left text-xs font-semibold text-[var(--fx-ink)] transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35 disabled:opacity-50"
                      >
                        <span className="leading-snug">{prompt}</span>
                        <ArrowRight
                          className="h-3.5 w-3.5 shrink-0 text-[var(--fx-ink-muted)]"
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isThisAudioLoading =
                    audioState.messageId === msg.id && audioState.status === 'loading';
                  const isThisAudioPlaying =
                    audioState.messageId === msg.id && audioState.status === 'playing';

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[92%] rounded-[10px] px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-line break-words ${
                          msg.role === 'user'
                            ? 'bg-[var(--fx-ink)] text-[var(--fx-cream)] font-medium'
                            : 'border border-[var(--fx-ink-line)] bg-[var(--fx-cream)] text-[var(--fx-ink)]'
                        }`}
                      >
                        {msg.text}

                        {msg.notice && (
                          <p className="mt-2 border-t border-[var(--fx-ink-line)] pt-1.5 text-[11px] font-medium text-[var(--fx-ink-muted)]">
                            {msg.notice}
                          </p>
                        )}
                      </div>

                      {msg.role === 'assistant' && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 px-0.5 text-[11px] text-[var(--fx-ink-muted)]">
                          {msg.provenance && <span>{msg.provenance}</span>}
                          {isSignedInOwner && (
                            <button
                              type="button"
                              disabled={!effectiveOnline && !isThisAudioPlaying && !isThisAudioLoading}
                              onClick={() => void handleToggleListen(msg)}
                              aria-pressed={isThisAudioPlaying || isThisAudioLoading}
                              className="fx-focus inline-flex items-center gap-1 rounded-[5px] border border-[var(--fx-ink)]/20 bg-[var(--fx-cream)] px-2 py-0.5 font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35 disabled:opacity-45"
                            >
                              {isThisAudioLoading ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  <span>{t('assistant.loadingAudio')}</span>
                                </>
                              ) : isThisAudioPlaying ? (
                                <>
                                  <VolumeX className="h-3 w-3" aria-hidden="true" />
                                  <span>{t('assistant.stopReading')}</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                                  <span>{t('assistant.readAloud')}</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {asking && (
                <div
                  role="status"
                  className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-3 py-2 text-xs font-semibold text-[var(--fx-ink-muted)]"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--fx-ink)]" aria-hidden="true" />
                  <span>{t('assistant.thinking')}</span>
                </div>
              )}

              {errorBanner && (
                <p
                  role="alert"
                  className="rounded-[8px] border border-red-800/40 bg-[#FFF5F4] px-3 py-2 text-xs font-semibold text-red-900"
                >
                  {errorBanner}
                </p>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitQuestion(input);
              }}
              className="border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-3 py-2.5 sm:rounded-b-[14px]"
            >
              {pttState !== 'idle' && (
                <p className="mb-1.5 text-[11px] font-bold text-[var(--fx-ink)]">
                  {pttState === 'recording'
                    ? t('assistant.pttListening')
                    : t('assistant.pttTranscribing')}
                </p>
              )}
              {micLockedByOther && pttState === 'idle' && !isGuestMode && (
                <p className="mb-1.5 text-[11px] font-medium text-[var(--fx-ink-muted)]">
                  {t('assistant.pttMicBusy')}
                </p>
              )}

              <div className="flex items-center gap-1.5">
                {isSignedInOwner && (
                  <button
                    type="button"
                    disabled={
                      !effectiveOnline || asking || pttState === 'transcribing' || micLockedByOther
                    }
                    onClick={() => void handleTogglePtt()}
                    aria-label={
                      pttState === 'recording'
                        ? t('assistant.pttStopAria')
                        : t('assistant.pttStartAria')
                    }
                    title={micLockedByOther ? t('assistant.pttMicBusy') : undefined}
                    className={`fx-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border transition-colors duration-150 disabled:opacity-45 ${
                      pttState === 'recording'
                        ? 'border-[var(--fx-ink)] bg-[var(--fx-gold)] text-[var(--fx-ink)]'
                        : 'border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] text-[var(--fx-ink)] hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/40'
                    }`}
                  >
                    {pttState === 'transcribing' ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : pttState === 'recording' ? (
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Mic className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                )}

                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={(!isGuestMode && !effectiveOnline) || asking}
                  maxLength={500}
                  placeholder={t('assistant.inputPlaceholder')}
                  aria-label={t('assistant.inputAria')}
                  className="fx-focus h-11 min-w-0 flex-1 rounded-[8px] border border-[var(--fx-ink)]/35 bg-white px-3 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/75 focus:border-[var(--fx-ink)] disabled:bg-[var(--fx-cream)] disabled:opacity-60"
                />

                <button
                  type="submit"
                  disabled={(!isGuestMode && !effectiveOnline) || asking || !input.trim()}
                  aria-label={t('assistant.sendAria')}
                  className="fx-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] text-[var(--fx-cream)] transition-colors duration-150 hover:bg-[#2A2724] disabled:opacity-45"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </form>
          </aside>
        </>
      )}
    </>
  );
}
