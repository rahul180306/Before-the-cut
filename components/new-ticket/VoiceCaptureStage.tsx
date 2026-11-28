"use client";


import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Pencil,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { formatShopTimestamp } from '@/lib/types';
import {
  formatSpeakerLabel,
  getLanguageDisplayLabel,
  MAX_RECORDING_SECONDS,
  MAX_TRANSCRIPT_CHARS,
  SUPPORTED_STT_LANGUAGES,
  type DraftConversationTurn,
  type DraftTurnSpeaker,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';
import { AudioWaveform } from './AudioWaveform';
import { GoldPin } from '@/components/queue/QueueBits';
import { TicketPreviewStrip, ScriptBadge, ClipTape } from './VoiceCaptureBits';

export type VoiceRecordingState = 'idle' | 'recording' | 'transcribing';
export type DraftSyncStatus =
  | 'idle'
  | 'checking'
  | 'synced'
  | 'needs-manual-review'
  | 'error';

export interface VoiceCaptureStageProps {
  isGuest?: boolean;
  onLoadGuestSample?: () => void;
  speaker: DraftTurnSpeaker;
  onSpeakerChange: (speaker: DraftTurnSpeaker) => void;
  spokenLanguageCode: SarvamSttLanguageCode;
  onSpokenLanguageCodeChange: (code: SarvamSttLanguageCode) => void;
  recordingState: VoiceRecordingState;
  elapsedSeconds: number;
  activeStream: MediaStream | null;
  micUnavailableReason: string | null;
  voiceError: string | null;
  voiceNotice: string | null;
  draftSyncStatus: DraftSyncStatus;
  combinedTranscriptLength: number;
  turns: DraftConversationTurn[];
  timezone: string;
  canReview: boolean;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onCancelRecording: () => void;
  onRetryMic: () => void;
  onAddTextTurn: (text: string) => void;
  onEditTurn: (turnId: string, nextText: string) => void;
  onDeleteTurn: (turnId: string) => void;
  onSwitchToManual: () => void;
  onGoToReview: () => void;
  onRetryLastSync: () => void;
}

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.min(seconds, MAX_RECORDING_SECONDS));
  return `00:${String(safe).padStart(2, '0')}`;
}

export function VoiceCaptureStage({
  isGuest = false,
  onLoadGuestSample,
  speaker,
  onSpeakerChange,
  spokenLanguageCode,
  onSpokenLanguageCodeChange,
  recordingState,
  elapsedSeconds,
  activeStream,
  micUnavailableReason,
  voiceError,
  voiceNotice,
  draftSyncStatus,
  combinedTranscriptLength,
  turns,
  timezone,
  canReview,
  onStartRecording,
  onStopRecording,
  onCancelRecording,
  onRetryMic,
  onAddTextTurn,
  onEditTurn,
  onDeleteTurn,
  onSwitchToManual,
  onGoToReview,
  onRetryLastSync,
}: VoiceCaptureStageProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const isRecording = recordingState === 'recording';
  const isTranscribing = recordingState === 'transcribing';
  const hasTurns = turns.length > 0;
  const exceedsLimit = combinedTranscriptLength > MAX_TRANSCRIPT_CHARS;

  const handleSubmitComposer = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed) return;
    onAddTextTurn(trimmed);
    setComposerText('');
    setComposerOpen(false);
  };

  const beginEditTurn = (turn: DraftConversationTurn) => {
    setEditingTurnId(turn.id);
    setEditingText(turn.originalText);
  };

  const saveEditTurn = (turnId: string) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    onEditTurn(turnId, trimmed);
    setEditingTurnId(null);
    setEditingText('');
  };

  const statusLabel = isGuest
    ? 'Guest demo · Voice requires sign-in'
    : isRecording
      ? `Recording · ${formatSpeakerLabel(speaker)}`
      : isTranscribing
        ? 'Transcribing clip…'
        : draftSyncStatus === 'checking'
          ? 'Checking latest turns…'
          : micUnavailableReason
            ? 'Microphone unavailable'
            : `Ready · ${formatSpeakerLabel(speaker)}`;

  const renderSpeakerAndLanguage = (compact = false) => (
    <div
      className={`flex flex-wrap items-center justify-center gap-2 ${
        compact ? 'w-full justify-between' : 'w-full max-w-2xl'
      }`}
    >
      <div
        role="group"
        aria-label="Speaker label for next clip (manual selection)"
        className="inline-flex items-end gap-2"
      >
        {(['customer', 'owner'] as const).map((option) => {
          const active = speaker === option;
          return (
            <button
              key={option}
              type="button"
              disabled={isRecording || isTranscribing}
              aria-pressed={active}
              onClick={() => onSpeakerChange(option)}
              className={`fx-focus relative inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] rounded-l-[12px] border-[1.5px] border-[var(--fx-ink)] py-1.5 pl-5 pr-3 text-xs sm:text-sm font-bold transition-all duration-200 disabled:opacity-60 ${
                option === 'customer' ? 'bg-[var(--fx-lilac)] text-[var(--fx-lilac-ink)]' : 'bg-[var(--fx-gold)] text-[var(--fx-ink)]'
              } ${
                active
                  ? '-rotate-3 -translate-y-0.5 shadow-[2px_3px_0_0_var(--fx-ink)]'
                  : 'opacity-60 saturate-50 hover:opacity-90'
              }`}
            >
              <span aria-hidden="true" className="absolute left-1.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full border border-[var(--fx-ink)] bg-[var(--fx-cream)]" />
              <span
                aria-hidden="true"
                className={
                  option === 'customer'
                    ? 'inline-flex items-center leading-none text-[11px] sm:text-[13px]'
                    : ''
                }
              >
                {option === 'customer' ? '👕' : '✂'}
              </span>
              {formatSpeakerLabel(option)}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <ScriptBadge code={spokenLanguageCode} />
        <label htmlFor="voice-spoken-language" className="sr-only">
          Spoken language
        </label>
        <select
          id="voice-spoken-language"
          value={spokenLanguageCode}
          disabled={isRecording || isTranscribing}
          onChange={(e) =>
            onSpokenLanguageCodeChange(e.target.value as SarvamSttLanguageCode)
          }
          className="fx-focus min-h-[42px] rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)] disabled:opacity-60"
        >
          {SUPPORTED_STT_LANGUAGES.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {lang.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const renderRecorderStage = () => (
    <div className="flex w-full max-w-3xl flex-col items-center text-center space-y-4">
      {renderSpeakerAndLanguage(false)}

      {/* Clear non-color-only status indicator */}
      <div
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-2 rounded-[8px] border px-3 py-1.5 text-xs sm:text-sm font-bold ${
          isRecording
            ? 'border-red-700 bg-red-50 text-red-950'
            : isTranscribing || draftSyncStatus === 'checking'
              ? 'border-[var(--fx-ink)]/30 bg-[var(--fx-lilac)]/55 text-[var(--fx-lilac-ink)]'
              : micUnavailableReason
                ? 'border-amber-700 bg-amber-50 text-amber-950'
                : 'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] text-[var(--fx-ink)]'
        }`}
      >
        {isRecording ? (
          <span
            className="h-2.5 w-2.5 rounded-full bg-red-700 motion-safe:animate-pulse"
            aria-hidden="true"
          />
        ) : isTranscribing || draftSyncStatus === 'checking' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : micUnavailableReason ? (
          <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Mic className="h-3.5 w-3.5 text-[var(--fx-ink-muted)]" aria-hidden="true" />
        )}
        <span>{statusLabel}</span>
      </div>

      {/* Oversized readable timer */}
      <div className="space-y-1">
        <p className="text-[48px] sm:text-[64px] font-extrabold tracking-[-0.04em] leading-none tabular-nums text-[var(--fx-ink)]">
          {formatElapsed(elapsedSeconds)}
        </p>
        <ClipTape elapsed={elapsedSeconds} max={MAX_RECORDING_SECONDS} recording={isRecording} />
        <p className="text-xs font-semibold tabular-nums text-[var(--fx-ink-muted)]">
          / {formatElapsed(MAX_RECORDING_SECONDS)} max per clip · labeled as{' '}
          <span className="font-bold text-[var(--fx-ink)]">
            {formatSpeakerLabel(speaker)}
          </span>
        </p>
      </div>

      {/* Single live waveform */}
      <div className="w-full py-1">
        <AudioWaveform stream={activeStream} isRecording={isRecording} />
        <TicketPreviewStrip recording={isRecording} transcribing={isTranscribing} demo={isGuest || !hasTurns} />
      </div>

      {/* Guest demo notice or Mic unavailable state */}
      {isGuest ? (
        <div
          role="status"
          className="relative w-full -rotate-[0.6deg] rounded-[4px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-4 pb-3.5 pt-4 text-left space-y-2 shadow-[3px_4px_0_0_var(--fx-ink)] [background-image:repeating-linear-gradient(transparent_0_23px,var(--fx-ink-line)_23px_24px)]"
        >
          <GoldPin className="absolute left-1/2 -top-1.5 -translate-x-1/2" />
          <p className="text-sm font-bold text-[var(--fx-ink)]">
            Live voice transcription is unavailable in Guest demo
          </p>
          <p className="text-xs sm:text-sm leading-relaxed text-[var(--fx-ink-muted)]">
            Audio transcription and AI extraction require a signed-in Google shop account. Use manual entry to create, review, and save demo tickets locally in this browser.
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onSwitchToManual}
              className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-sm font-bold text-[var(--fx-cream)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)]"
            >
              <span>Type instead</span>
            </button>
            {onLoadGuestSample && (
              <button
                type="button"
                onClick={onLoadGuestSample}
                className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/35 bg-white px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
              >
                <span>Load demo sample</span>
              </button>
            )}
          </div>
        </div>
      ) : micUnavailableReason ? (
        <div
          role="alert"
          className="w-full rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-4 text-left space-y-3 fx-editorial-shadow-xs"
        >
          <p className="text-sm font-bold text-[var(--fx-ink)]">
            Microphone is not available right now
          </p>
          <p className="text-xs sm:text-sm leading-relaxed text-[var(--fx-ink-muted)]">
            {micUnavailableReason}
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onSwitchToManual}
              className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-sm font-bold text-[var(--fx-cream)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)]"
            >
              <span>Type instead</span>
            </button>
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/35 bg-white px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Paste or dictate</span>
            </button>
            <button
              type="button"
              onClick={onRetryMic}
              className="fx-focus inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream)] px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] hover:border-[var(--fx-ink)]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Try mic again</span>
            </button>
          </div>
        </div>
      ) : (
        <p className="max-w-lg text-xs leading-relaxed text-[var(--fx-ink-muted)]">
          Ask the customer for permission before recording. Audio may be transcribed with Sarvam or Groq and is never stored.
        </p>
      )}
    </div>
  );

  const renderConversationList = () => (
    <div className="space-y-2.5">
      {exceedsLimit && (
        <div
          role="status"
          className="rounded-[10px] border-[1.5px] border-amber-700 bg-amber-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-amber-950 flex items-start gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-800" aria-hidden="true" />
          <span>
            Conversation is {combinedTranscriptLength.toLocaleString()} characters (over the{' '}
            {MAX_TRANSCRIPT_CHARS.toLocaleString()}-character automatic extraction limit). All turns
            stay visible below — review ticket fields manually before confirming.
          </span>
        </div>
      )}

      {turns.map((turn, index) => {
        const isEditing = editingTurnId === turn.id;
        const speakerBadgeClass =
          turn.speaker === 'customer'
            ? 'bg-[var(--fx-lilac)] text-[var(--fx-lilac-ink)] border-[var(--fx-ink)]/25'
            : 'bg-[#F3EFE2] text-[var(--fx-ink)] border-[var(--fx-ink)]/20';

        return (
          <article
            key={turn.id}
            className="rounded-[10px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center rounded-[6px] border px-2 py-0.5 text-[11px] font-bold ${speakerBadgeClass}`}
                >
                  Turn {index + 1} · {formatSpeakerLabel(turn.speaker)}
                </span>
                <span className="text-[11px] font-medium tabular-nums text-[var(--fx-ink-muted)]">
                  {formatShopTimestamp(turn.capturedAt, timezone)}
                </span>
                {turn.translationPending && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--fx-ink-muted)]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>Translating…</span>
                  </span>
                )}
              </div>

              {!isEditing && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isRecording}
                    aria-label={`Edit turn ${index + 1}`}
                    onClick={() => beginEditTurn(turn)}
                    className="fx-focus inline-flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--fx-ink-muted)] hover:bg-[var(--fx-cream)] hover:text-[var(--fx-ink)] disabled:opacity-45"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={isRecording}
                    aria-label={`Delete turn ${index + 1}`}
                    onClick={() => onDeleteTurn(turn.id)}
                    className="fx-focus inline-flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--fx-ink-muted)] hover:bg-red-50 hover:text-red-700 disabled:opacity-45"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {isEditing ? (
              <div className="space-y-2">
                <label htmlFor={`edit-turn-${turn.id}`} className="sr-only">
                  Edit turn {index + 1} wording
                </label>
                <textarea
                  id={`edit-turn-${turn.id}`}
                  rows={2}
                  maxLength={MAX_TRANSCRIPT_CHARS}
                  value={editingText}
                  onChange={(e) => setEditingText(e.target.value)}
                  className="fx-focus w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!editingText.trim()}
                    onClick={() => saveEditTurn(turn.id)}
                    className="fx-focus inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save &amp; update</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTurnId(null);
                      setEditingText('');
                    }}
                    className="fx-focus inline-flex min-h-[38px] items-center rounded-[8px] border border-[var(--fx-ink)]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[var(--fx-ink)]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-sm sm:text-[15px] font-semibold leading-relaxed text-[var(--fx-ink)] break-words">
                  {turn.translatedText || turn.originalText}
                </p>
                {turn.wasTranslated &&
                  turn.originalText.trim().toLowerCase() !==
                    turn.translatedText.trim().toLowerCase() && (
                    <p className="flex items-start gap-1.5 border-t border-[var(--fx-ink-line)] pt-1.5 text-xs leading-relaxed text-[var(--fx-ink-muted)] break-words">
                      <Languages className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <span className="font-bold">
                          Original ({getLanguageDisplayLabel(turn.spokenLanguageCode)}):
                        </span>{' '}
                        {turn.originalText}
                      </span>
                    </p>
                  )}
                {turn.translationError && (
                  <p className="text-xs font-semibold text-amber-900">
                    {turn.translationError}
                  </p>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {/* Main middle workspace: empty = centered stage; turns exist = responsive split / compact header + scrollable turns */}
      {!hasTurns ? (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-8 lg:px-12">
          <div className="mx-auto flex min-h-full max-w-[1440px] flex-col items-center justify-center">
            {renderRecorderStage()}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden md:grid md:grid-cols-12 md:mx-auto md:w-full md:max-w-[1440px]">
          {/* Mobile compact capture band (fixed above scrollable conversation list) */}
          <div className="shrink-0 border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-4 py-3 space-y-2.5 md:hidden">
            {renderSpeakerAndLanguage(true)}
            <div className="flex items-center justify-between gap-3">
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 min-w-0"
              >
                {isRecording ? (
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-700 motion-safe:animate-pulse"
                    aria-hidden="true"
                  />
                ) : isTranscribing || draftSyncStatus === 'checking' ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--fx-ink)]" aria-hidden="true" />
                ) : (
                  <Mic className="h-3.5 w-3.5 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                )}
                <span className="truncate text-xs font-bold text-[var(--fx-ink)]">
                  {statusLabel}
                </span>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <AudioWaveform
                  stream={activeStream}
                  isRecording={isRecording}
                  compact
                />
                <span className="text-sm font-extrabold tabular-nums text-[var(--fx-ink)]">
                  {formatElapsed(elapsedSeconds)}/{formatElapsed(MAX_RECORDING_SECONDS)}
                </span>
              </div>
            </div>
          </div>

          {/* Desktop/tablet left column: centered recorder instrument */}
          <div className="hidden md:col-span-5 md:flex md:flex-col md:items-center md:justify-center md:border-r md:border-[var(--fx-ink-line)] md:px-6 md:py-6 md:overflow-y-auto">
            {renderRecorderStage()}
          </div>

          {/* Conversation panel (scrollable on both mobile and desktop) */}
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden md:col-span-7">
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-4 py-2.5 sm:px-6">
              <h2 className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]">
                Captured conversation ({turns.length})
              </h2>
              {draftSyncStatus === 'checking' && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fx-lilac-ink)]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Updating draft…</span>
                </span>
              )}
              {draftSyncStatus === 'synced' && (
                <span className="text-xs font-semibold text-[#18381D]">
                  Draft synced
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6 sm:py-4">
              {renderConversationList()}
            </div>
          </div>
        </div>
      )}

      {/* Optional inline Paste / Wispr Flow dictation drawer */}
      {composerOpen && (
        <form
          onSubmit={handleSubmitComposer}
          className="shrink-0 border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)] px-4 py-3 sm:px-8 lg:px-12"
        >
          <div className="mx-auto max-w-[1440px] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="voice-paste-input"
                className="text-xs font-bold text-[var(--fx-ink)]"
              >
                Dictate with Wispr Flow or paste wording ({formatSpeakerLabel(speaker)})
              </label>
              <button
                type="button"
                aria-label="Close paste or dictate panel"
                onClick={() => setComposerOpen(false)}
                className="fx-focus inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--fx-ink-muted)] hover:bg-[var(--fx-cream)] hover:text-[var(--fx-ink)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <textarea
                id="voice-paste-input"
                rows={2}
                maxLength={MAX_TRANSCRIPT_CHARS}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                placeholder="Type, paste, or dictate directly here (e.g., Keep the gold border, sleeve length 9½ inches)"
                className="fx-focus flex-1 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3 py-2 text-sm font-medium text-[var(--fx-ink)] placeholder:text-[var(--fx-ink-muted)]/60"
              />
              <button
                type="submit"
                disabled={!composerText.trim() || isRecording || isTranscribing}
                className="fx-focus inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] px-4 py-2 text-sm font-bold text-[var(--fx-ink)] fx-editorial-shadow-xs disabled:opacity-50"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Add turn</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Inline recoverable error / notice bar above fixed action bar */}
      {(voiceError || (voiceNotice && !isRecording)) && (
        <div className="shrink-0 border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-4 py-2 sm:px-8 lg:px-12">
          <div className="mx-auto max-w-[1440px]">
            {voiceError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border-[1.5px] border-red-700 bg-red-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-red-900"
              >
                <span className="flex-1 min-w-[200px]">{voiceError}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {hasTurns && draftSyncStatus === 'error' ? (
                    <button
                      type="button"
                      onClick={onRetryLastSync}
                      className="fx-focus inline-flex min-h-[36px] items-center gap-1 rounded-[6px] border border-red-700 bg-white px-2.5 py-1 text-xs font-bold text-red-950 hover:bg-red-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Retry check</span>
                    </button>
                  ) : (
                    !micUnavailableReason && (
                      <button
                        type="button"
                        onClick={onStartRecording}
                        className="fx-focus inline-flex min-h-[36px] items-center gap-1 rounded-[6px] border border-red-700 bg-white px-2.5 py-1 text-xs font-bold text-red-950 hover:bg-red-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Try again</span>
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={onSwitchToManual}
                    className="fx-focus inline-flex min-h-[36px] items-center rounded-[6px] border border-[var(--fx-ink)]/40 bg-white px-2.5 py-1 text-xs font-bold text-[var(--fx-ink)]"
                  >
                    Type instead
                  </button>
                </div>
              </div>
            ) : (
              voiceNotice && (
                <p
                  role="status"
                  className="text-xs font-semibold text-[var(--fx-ink-muted)]"
                >
                  {voiceNotice}
                </p>
              )
            )}
          </div>
        </div>
      )}

      {/* Fixed Bottom Action Bar — matches Before the Cut button tokens */}
      <div className="shrink-0 border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2.5 sm:gap-4">
          {/* Left slot: Cancel while recording, Type instead in guest mode, otherwise Paste/Dictate */}
          {isRecording ? (
            <button
              type="button"
              onClick={onCancelRecording}
              className="fx-focus inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3.5 sm:px-4 py-2 text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          ) : isGuest ? (
            <button
              type="button"
              onClick={onSwitchToManual}
              className="fx-focus inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
            >
              <Pencil className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
              <span>Type instead</span>
            </button>
          ) : (
            <button
              type="button"
              aria-expanded={composerOpen}
              onClick={() => setComposerOpen((open) => !open)}
              className="fx-focus inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
            >
              <Pencil className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Paste / dictate</span>
              <span className="xs:hidden sm:hidden">Dictate</span>
            </button>
          )}

          {/* Center primary slot: Record or Stop */}
          {isRecording ? (
            <button
              type="button"
              onClick={onStopRecording}
              className="fx-focus inline-flex min-h-[52px] flex-1 sm:flex-none sm:min-w-[210px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm sm:text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all duration-150 hover:bg-[#2A2724]"
            >
              <Square
                className="h-4 w-4 fill-current text-[var(--fx-gold)]"
                aria-hidden="true"
              />
              <span>Stop clip</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isGuest || isTranscribing || Boolean(micUnavailableReason)}
              onClick={onStartRecording}
              className="fx-focus inline-flex min-h-[52px] flex-1 sm:flex-none sm:min-w-[210px] items-center justify-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm sm:text-[15px] font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0 disabled:opacity-55 disabled:hover:translate-y-0"
            >
              {isTranscribing ? (
                <Loader2
                  className="h-4 w-4 animate-spin text-[var(--fx-gold)]"
                  aria-hidden="true"
                />
              ) : isGuest ? (
                <MicOff className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
              ) : (
                <Mic className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
              )}
              <span>
                {isGuest
                  ? 'Voice requires sign-in'
                  : isTranscribing
                    ? 'Transcribing…'
                    : hasTurns
                      ? `Record ${formatSpeakerLabel(speaker).toLowerCase()}`
                      : 'Record'}
              </span>
            </button>
          )}

          {/* Right slot: Review ticket */}
          <button
            type="button"
            disabled={!canReview || isRecording || isTranscribing}
            onClick={onGoToReview}
            className={`fx-focus inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[8px] border-[1.5px] px-3.5 sm:px-5 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition-all duration-150 disabled:opacity-45 disabled:hover:translate-y-0 ${
              canReview && !isRecording && !isTranscribing
                ? 'border-[var(--fx-ink)] bg-[var(--fx-gold)] text-[var(--fx-ink)] fx-editorial-shadow-xs hover:-translate-y-0.5'
                : 'border-[var(--fx-ink)]/25 bg-[var(--fx-cream-card)] text-[var(--fx-ink-muted)]'
            }`}
          >
            <span>Review ticket</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
