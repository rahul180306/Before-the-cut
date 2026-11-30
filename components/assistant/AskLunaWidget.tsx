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
  parseVoiceTranscribeResponse,
} from '@/lib/assistant-client';
import {
  answerGuestLocalTicketQuestion,
  buildTicketContextSummary,
  type TicketAssistantRef,
} from '@/lib/assistant-engine';
import {
  type AssistantChatScopeContext,
  type PersistedAssistantMessage,
  resolveAuthorizedChatScope,
  TicketChatSessionCoordinator,
} from '@/lib/assistant-chat-store';
import { subscribeOfflineSessionWipe } from '@/lib/offline-queue-db';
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
  sequence: number;
  createdAt: string;
}

const MAX_STORED_MESSAGES = 60;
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

function toUiChatMessage(msg: PersistedAssistantMessage, ticket: TicketRecord): ChatMessage {
  return {
    id: msg.messageId,
    role: msg.role,
    text: msg.text,
    ...(msg.provenance ? { provenance: msg.provenance } : {}),
    ...(msg.notice ? { notice: msg.notice } : {}),
    ticketRef: {
      ticketId: ticket.ticketId,
      ticketNumber: msg.ticketNumber || ticket.ticketNumber,
      garment: ticket.garment,
      status: ticket.status,
      latestRevisionNumber: msg.revisionNumber ?? ticket.latestRevisionNumber,
      confirmedRevisionNumber: ticket.confirmedRevisionNumber,
      updatedAt: ticket.updatedAt,
    },
    sequence: msg.sequence,
    createdAt: msg.createdAt,
  };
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
  const activeUid = firebaseUser?.uid ?? null;

  const chatScopeContext = useMemo<AssistantChatScopeContext | null>(() => {
    if (isGuestMode) {
      return {
        mode: 'preview',
        authenticatedUid: null,
        ticketShopId: ticket.shopId,
        ticketId: ticket.ticketId,
      };
    }
    if (isSignedInOwner && activeUid) {
      return {
        mode: 'firebase',
        authenticatedUid: activeUid,
        ticketShopId: ticket.shopId,
        ticketId: ticket.ticketId,
      };
    }
    return null;
  }, [isGuestMode, isSignedInOwner, activeUid, ticket.shopId, ticket.ticketId]);

  const currentScopeKey = useMemo(() => {
    if (!chatScopeContext) return null;
    try {
      return resolveAuthorizedChatScope(chatScopeContext).scopeKey;
    } catch {
      return null;
    }
  }, [chatScopeContext]);

  const [open, setOpen] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(() => Boolean(currentScopeKey));
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [revisionChangedRev, setRevisionChangedRev] = useState<number | null>(null);

  // Voice push-to-talk input state (speech playback / TTS has been removed)
  const [pttState, setPttState] = useState<'idle' | 'recording' | 'transcribing'>('idle');

  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pttTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const activeTicketIdRef = useRef(ticket.ticketId);
  const activeScopeKeyRef = useRef<string | null>(null);
  const [coordinator] = useState(() => new TicketChatSessionCoordinator());

  const [trackedScope, setTrackedScope] = useState<{
    scopeKey: string | null;
    ticketId: string;
    rev: number;
    updatedAt: string;
  }>({
    scopeKey: currentScopeKey,
    ticketId: ticket.ticketId,
    rev: ticket.latestRevisionNumber,
    updatedAt: ticket.updatedAt,
  });

  // Reset UI state immediately when switching tickets or accounts
  if (
    trackedScope.ticketId !== ticket.ticketId ||
    trackedScope.scopeKey !== currentScopeKey
  ) {
    setTrackedScope({
      scopeKey: currentScopeKey,
      ticketId: ticket.ticketId,
      rev: ticket.latestRevisionNumber,
      updatedAt: ticket.updatedAt,
    });
    setMessages([]);
    setHistoryLoading(Boolean(currentScopeKey));
    setInput('');
    setAsking(false);
    setPttState('idle');
    setConfirmingClear(false);
    setClearingHistory(false);
    setErrorBanner(null);
    setRevisionChangedRev(null);
  } else if (
    trackedScope.rev !== ticket.latestRevisionNumber ||
    trackedScope.updatedAt !== ticket.updatedAt
  ) {
    setTrackedScope({
      scopeKey: currentScopeKey,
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

  const closePanel = useCallback(() => {
    setConfirmingClear(false);
    setOpen(false);
    window.setTimeout(() => {
      launcherRef.current?.focus();
    }, 0);
  }, []);

  // Load persisted ticket-specific chat history on mount, reload, or ticket/account switch
  useEffect(() => {
    activeTicketIdRef.current = ticket.ticketId;
    activeScopeKeyRef.current = currentScopeKey;

    if (!chatScopeContext || !currentScopeKey) {
      return;
    }

    let cancelled = false;

    coordinator
      .activateAndLoad(chatScopeContext)
      .then((res) => {
        if (
          cancelled ||
          !mountedRef.current ||
          activeScopeKeyRef.current !== res.scopeKey
        ) {
          return;
        }
        setMessages(
          res.messages.map((m) => toUiChatMessage(m, ticket)).slice(-MAX_STORED_MESSAGES)
        );
        setHistoryLoading(false);
      })
      .catch(() => {
        if (cancelled || !mountedRef.current) return;
        setHistoryLoading(false);
        setErrorBanner(t('assistant.historyError'));
      });

    return () => {
      cancelled = true;
    };
  }, [chatScopeContext, coordinator, currentScopeKey, ticket, t]);

  // Clear in-memory chat state if sign-out or account switch occurs
  useEffect(() => {
    return subscribeOfflineSessionWipe((event) => {
      if (event.type === 'SIGN_OUT' || event.type === 'ACCOUNT_SWITCH') {
        askAbortRef.current?.abort();
        askAbortRef.current = null;
        transcribeAbortRef.current?.abort();
        transcribeAbortRef.current = null;
        stopPttHardware();
        setPttState('idle');
        setMessages([]);
        setConfirmingClear(false);
        setAsking(false);
        setErrorBanner(null);
      }
    });
  }, [stopPttHardware]);

  // Synchronize ticket chat history across multiple open tabs for the same ticket
  useEffect(() => {
    if (typeof window === 'undefined' || !chatScopeContext) return;
    let targetStorageKey = '';
    try {
      targetStorageKey = resolveAuthorizedChatScope(chatScopeContext).localStorageKey;
    } catch {
      return;
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== targetStorageKey) return;
      try {
        const synced = coordinator.applyExternalStorageSync(chatScopeContext, event.newValue);
        if (synced.cleared) {
          askAbortRef.current?.abort();
          askAbortRef.current = null;
          transcribeAbortRef.current?.abort();
          transcribeAbortRef.current = null;
          stopPttHardware();
          setPttState('idle');
          setAsking(false);
          setConfirmingClear(false);
          setMessages([]);
        } else {
          setMessages(
            synced.messages
              .map((m) => toUiChatMessage(m, ticket))
              .slice(-MAX_STORED_MESSAGES)
          );
        }
      } catch {
        // Ignore cross-tab sync errors
      }
    };

    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
    };
  }, [chatScopeContext, coordinator, ticket, stopPttHardware]);

  // Cleanup hardware & in-flight requests on unmount or ticketId change
  useEffect(() => {
    mountedRef.current = true;
    activeTicketIdRef.current = ticket.ticketId;
    return () => {
      mountedRef.current = false;
      askAbortRef.current?.abort();
      askAbortRef.current = null;
      transcribeAbortRef.current?.abort();
      transcribeAbortRef.current = null;
      stopPttHardware();
    };
  }, [ticket.ticketId, stopPttHardware]);

  // Escape key & focus management when panel opens
  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (confirmingClear) {
          setConfirmingClear(false);
          return;
        }
        closePanel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, confirmingClear, closePanel]);

  // Auto-scroll chat log when messages update
  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, asking, open]);

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || asking || historyLoading || clearingHistory || !chatScopeContext) return;

      setErrorBanner(null);
      setRevisionChangedRev(null);
      setConfirmingClear(false);
      setInput('');

      const turnHandle = coordinator.beginTurn(chatScopeContext);
      const baseSeq = coordinator.nextSequence(chatScopeContext);
      const nowIso = new Date().toISOString();

      const persistedUserMsg: PersistedAssistantMessage = {
        messageId: makeMsgId(),
        ticketId: ticket.ticketId,
        shopId: turnHandle.shopId,
        role: 'user',
        text: question,
        ticketNumber: ticket.ticketNumber,
        revisionNumber: ticket.latestRevisionNumber,
        sequence: baseSeq,
        createdAt: nowIso,
      };
      const userMsg = toUiChatMessage(persistedUserMsg, ticket);

      const priorHistory = messages.slice(-6).map((m) => ({
        role: m.role,
        text: m.text.slice(0, 300),
      }));

      // Guest mode: safe local-only deterministic checks on this opened local/sample ticket (ZERO cloud calls)
      if (isGuestMode) {
        const localReply = answerGuestLocalTicketQuestion({
          question,
          ticket,
          timezone: shopTimezone,
          locale,
          history: priorHistory,
        });
        const persistedAssistantMsg: PersistedAssistantMessage = {
          messageId: makeMsgId(),
          ticketId: ticket.ticketId,
          shopId: turnHandle.shopId,
          role: 'assistant',
          text: localReply.answer,
          provenance: localReply.provenance,
          ticketNumber: ticket.ticketNumber,
          revisionNumber: ticket.latestRevisionNumber,
          sequence: baseSeq + 1,
          createdAt: new Date().toISOString(),
        };
        const commitRes = await coordinator.commitTurn(chatScopeContext, turnHandle, [
          persistedUserMsg,
          persistedAssistantMsg,
        ]);
        if (
          mountedRef.current &&
          commitRes.committed &&
          activeScopeKeyRef.current === turnHandle.scopeKey
        ) {
          setMessages(
            commitRes.messages
              .map((m) => toUiChatMessage(m, ticket))
              .slice(-MAX_STORED_MESSAGES)
          );
        }
        return;
      }

      if (!isSignedInOwner || !firebaseUser || !shop) return;
      if (!effectiveOnline) {
        setInput(question);
        setErrorBanner(t('assistant.offlineNotice'));
        return;
      }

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

        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          activeTicketIdRef.current !== activeTicketId ||
          activeScopeKeyRef.current !== turnHandle.scopeKey ||
          coordinator.getEpoch(turnHandle.scopeKey) !== turnHandle.epoch
        ) {
          return;
        }

        const data = parsed.data;
        const persistedAssistantMsg: PersistedAssistantMessage = {
          messageId: makeMsgId(),
          ticketId: ticket.ticketId,
          shopId: turnHandle.shopId,
          role: 'assistant',
          text: data.answer,
          ...(data.provenance ? { provenance: data.provenance } : {}),
          ...(data.notice ? { notice: data.notice } : {}),
          ticketNumber: ticket.ticketNumber,
          revisionNumber: ticket.latestRevisionNumber,
          sequence: baseSeq + 1,
          createdAt: new Date().toISOString(),
        };

        const commitRes = await coordinator.commitTurn(chatScopeContext, turnHandle, [
          persistedUserMsg,
          persistedAssistantMsg,
        ]);

        if (
          !mountedRef.current ||
          !commitRes.committed ||
          activeScopeKeyRef.current !== turnHandle.scopeKey
        ) {
          return;
        }

        setMessages(
          commitRes.messages
            .map((m) => toUiChatMessage(m, ticket))
            .slice(-MAX_STORED_MESSAGES)
        );
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (
          !mountedRef.current ||
          activeTicketIdRef.current !== activeTicketId ||
          activeScopeKeyRef.current !== turnHandle.scopeKey ||
          coordinator.getEpoch(turnHandle.scopeKey) !== turnHandle.epoch
        ) {
          return;
        }
        // Roll back the uncommitted optimistic user bubble and restore the typed question for easy retry
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        setInput((curr) => curr || question);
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
      historyLoading,
      clearingHistory,
      chatScopeContext,
      coordinator,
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
      if (isGuest || !isSignedInOwner || !firebaseUser || !chatScopeContext) return;
      setPttState('transcribing');
      setErrorBanner(null);

      const pttTurnHandle = coordinator.beginTurn(chatScopeContext);

      transcribeAbortRef.current?.abort();
      const controller = new AbortController();
      transcribeAbortRef.current = controller;
      const activeTicketId = ticket.ticketId;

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
            signal: controller.signal,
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
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          activeTicketIdRef.current !== activeTicketId ||
          activeScopeKeyRef.current !== pttTurnHandle.scopeKey ||
          coordinator.getEpoch(pttTurnHandle.scopeKey) !== pttTurnHandle.epoch
        ) {
          return;
        }
        setPttState('idle');
        await submitQuestion(parsed.transcript);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (
          !mountedRef.current ||
          activeTicketIdRef.current !== activeTicketId ||
          activeScopeKeyRef.current !== pttTurnHandle.scopeKey ||
          coordinator.getEpoch(pttTurnHandle.scopeKey) !== pttTurnHandle.epoch
        ) {
          return;
        }
        setPttState('idle');
        setErrorBanner(
          err instanceof Error && err.message ? err.message : t('assistant.errorGeneric')
        );
      } finally {
        if (mountedRef.current && transcribeAbortRef.current === controller) {
          transcribeAbortRef.current = null;
        }
      }
    },
    [
      isGuest,
      isSignedInOwner,
      firebaseUser,
      chatScopeContext,
      coordinator,
      locale,
      submitQuestion,
      t,
      ticket.ticketId,
    ]
  );

  const handleTogglePtt = async () => {
    if (isGuestMode || historyLoading || clearingHistory) return;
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

  const handleRequestClearChat = () => {
    if (historyLoading || clearingHistory) return;
    setErrorBanner(null);
    setConfirmingClear(true);
  };

  const handleConfirmClearChat = async () => {
    if (!chatScopeContext || clearingHistory) return;
    setClearingHistory(true);
    setErrorBanner(null);

    // Abort in-flight requests and stop active voice recording immediately, bumping epoch so late replies are dropped
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    stopPttHardware();
    setPttState('idle');
    setAsking(false);
    setMessages([]);
    setRevisionChangedRev(null);

    try {
      await coordinator.clearHistory(chatScopeContext);
      if (mountedRef.current) {
        setConfirmingClear(false);
      }
    } catch {
      if (mountedRef.current) {
        setErrorBanner(t('assistant.clearError'));
      }
    } finally {
      if (mountedRef.current) {
        setClearingHistory(false);
      }
    }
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
    if (status === 'loading') {
      return (
        <div
          role="status"
          aria-busy="true"
          className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] sm:right-5 sm:bottom-5 z-40 inline-flex items-center gap-2 rounded-full border-[1.5px] border-[var(--fx-ink)]/60 bg-[var(--fx-cream-card)] px-3.5 py-2.5 text-xs font-bold text-[var(--fx-ink-muted)] fx-editorial-shadow-xs"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--fx-ink)]" aria-hidden="true" />
          <span>Ask Luna · {ticket.ticketNumber}</span>
        </div>
      );
    }
    return null;
  }

  const micLockedByOther = activeMicOwner !== null && activeMicOwner !== 'ask-luna';

  return (
    <>
      {/* Fixed bottom-right floating Ask Luna button (ticket pages only; hidden on mobile while sheet is open) */}
      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? closePanel() : setOpen(true))}
        aria-expanded={open}
        aria-controls="ask-luna-panel"
        aria-label={open ? t('assistant.closeAria') : t('assistant.launcherAria')}
        className={`fx-focus fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] sm:right-5 sm:bottom-5 z-40 min-h-[46px] items-center gap-2 rounded-full border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-xs sm:text-sm font-bold text-[var(--fx-cream)] fx-editorial-shadow-sm transition-transform duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0 ${
          open ? 'hidden sm:inline-flex' : 'inline-flex'
        }`}
      >
        <Sparkles className="h-4 w-4 shrink-0 text-[var(--fx-gold)]" aria-hidden="true" />
        <span className="whitespace-nowrap">Ask Luna</span>
        <span className="rounded-[5px] border border-[var(--fx-cream)]/25 bg-[var(--fx-cream)]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[var(--fx-gold)]">
          {ticket.ticketNumber}
        </span>
        {open && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fx-cream)]/80" aria-hidden="true" />}
      </button>

      {/* Anchored right-side ticket chatbot panel (desktop) / safe-area bottom sheet (mobile) */}
      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={closePanel}
            className="fixed inset-0 z-40 bg-black/35 sm:hidden"
          />

          <aside
            id="ask-luna-panel"
            role="dialog"
            aria-modal="false"
            aria-labelledby="ask-luna-heading"
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[75dvh] flex-col rounded-t-[16px] border-t-[1.5px] border-x-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] pb-[env(safe-area-inset-bottom)] fx-editorial-shadow sm:inset-x-auto sm:right-5 sm:bottom-[4.85rem] sm:h-[min(580px,calc(100dvh-6.25rem))] sm:w-[400px] sm:max-w-[calc(100vw-2.5rem)] sm:rounded-[14px] sm:border-[1.5px] sm:pb-0"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-4 py-3 rounded-t-[14px]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Sparkles className="h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                  <h2
                    id="ask-luna-heading"
                    className="text-sm font-extrabold tracking-[-0.01em] text-[var(--fx-ink)] truncate"
                  >
                    Ask Luna
                  </h2>
                  <span className="rounded-[5px] border border-[var(--fx-ink)]/25 bg-[var(--fx-lilac)]/55 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--fx-ink)]">
                    {ticket.ticketNumber}
                  </span>
                  {isGuestMode && (
                    <span className="rounded-[5px] border border-[var(--fx-ink)]/30 bg-[var(--fx-gold)]/45 px-1.5 py-0.5 text-[10px] font-bold text-[var(--fx-ink)]">
                      {t('assistant.guestBadge')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-semibold tabular-nums text-[var(--fx-ink-muted)] truncate">
                  {t('assistant.subtitle', {
                    ticketNumber: ticket.ticketNumber,
                    rev: String(ticket.latestRevisionNumber),
                  })}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {messages.length > 0 && !confirmingClear && (
                  <button
                    type="button"
                    data-testid="ask-luna-clear-trigger"
                    onClick={handleRequestClearChat}
                    title={t('assistant.clearChat')}
                    aria-label={t('assistant.clearChat')}
                    className="fx-focus inline-flex h-9 items-center gap-1 rounded-[7px] border border-[var(--fx-ink)]/20 bg-[var(--fx-cream-card)] px-2 text-xs font-bold text-[var(--fx-ink-muted)] hover:border-[var(--fx-ink)] hover:text-[var(--fx-ink)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only sm:not-sr-only">{t('assistant.clearChat')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closePanel}
                  title={t('assistant.closeAria')}
                  aria-label={t('assistant.closeAria')}
                  className="fx-focus inline-flex h-9 items-center gap-1 rounded-[7px] border border-[var(--fx-ink)]/25 bg-[var(--fx-cream-card)] px-2 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">{t('common.close')}</span>
                </button>
              </div>
            </div>

            {/* Clear History Confirmation Step */}
            {confirmingClear && (
              <div
                role="alertdialog"
                aria-label={t('assistant.clearChat')}
                data-testid="ask-luna-clear-confirm-bar"
                className="border-b border-[var(--fx-ink)] bg-[#FFF5F4] px-4 py-2.5 text-xs"
              >
                <p className="font-bold text-[var(--fx-ink)] leading-snug">
                  {t('assistant.clearConfirmPrompt', { ticketNumber: ticket.ticketNumber })}
                </p>
                <div className="mt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    data-testid="ask-luna-clear-confirm-cancel"
                    disabled={clearingHistory}
                    onClick={() => setConfirmingClear(false)}
                    className="fx-focus inline-flex min-h-[32px] items-center rounded-[7px] border border-[var(--fx-ink)]/35 bg-white px-2.5 py-1 text-[11px] font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)] disabled:opacity-50"
                  >
                    {t('assistant.clearConfirmCancel')}
                  </button>
                  <button
                    type="button"
                    data-testid="ask-luna-clear-confirm-yes"
                    disabled={clearingHistory}
                    onClick={() => void handleConfirmClearChat()}
                    className="fx-focus inline-flex min-h-[32px] items-center gap-1 rounded-[7px] border border-red-900 bg-red-800 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-900 disabled:opacity-50"
                  >
                    {clearingHistory ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        <span>{t('assistant.clearingHistory')}</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>{t('assistant.clearConfirmYes')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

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
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
              {historyLoading ? (
                <div
                  role="status"
                  aria-busy="true"
                  className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-3 py-2 text-xs font-semibold text-[var(--fx-ink-muted)]"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--fx-ink)]" aria-hidden="true" />
                  <span>{t('assistant.loadingHistory', { ticketNumber: ticket.ticketNumber })}</span>
                </div>
              ) : messages.length === 0 ? (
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
                        disabled={(!isGuestMode && !effectiveOnline) || asking || historyLoading || clearingHistory}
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
                <>
                  <p className="text-[11px] font-semibold text-[var(--fx-ink-muted)]">
                    {isGuestMode
                      ? t('assistant.historySavedGuest', { ticketNumber: ticket.ticketNumber })
                      : t('assistant.historySavedCloud', { ticketNumber: ticket.ticketNumber })}
                  </p>
                  {messages.map((msg) => (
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

                      {msg.role === 'assistant' && msg.provenance && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 px-0.5 text-[11px] text-[var(--fx-ink-muted)]">
                          <span>{msg.provenance}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </>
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
                      !effectiveOnline ||
                      asking ||
                      historyLoading ||
                      clearingHistory ||
                      pttState === 'transcribing' ||
                      micLockedByOther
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
                  disabled={(!isGuestMode && !effectiveOnline) || asking || historyLoading || clearingHistory}
                  maxLength={500}
                  placeholder={t('assistant.inputPlaceholder')}
                  aria-label={t('assistant.inputAria')}
                  className="fx-focus h-11 min-w-0 flex-1 rounded-[8px] border border-[var(--fx-ink)]/35 bg-white px-3 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/75 focus:border-[var(--fx-ink)] disabled:bg-[var(--fx-cream)] disabled:opacity-60"
                />

                <button
                  type="submit"
                  disabled={
                    (!isGuestMode && !effectiveOnline) ||
                    asking ||
                    historyLoading ||
                    clearingHistory ||
                    !input.trim()
                  }
                  aria-label={t('assistant.sendAria')}
                  className="fx-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] border border-[var(--fx-ink)] bg-[var(--fx-ink)] text-[var(--fx-cream)] transition-colors duration-150 hover:bg-[#2A2724] disabled:opacity-45"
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
