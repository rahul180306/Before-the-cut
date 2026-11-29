import type { SupportedLanguage } from './types';
import {
  ExplabsConfigError,
  ExplabsUpstreamError,
  extractAlterationWithLuna,
  getExplabsApiKey,
} from './explabs-luna-server.ts';
import {
  extractAlterationWithSarvam,
  SarvamConfigError,
  SarvamUpstreamError,
  shouldTranslateForOwner,
  translateTextWithSarvam,
} from './sarvam-server.ts';
import type { ExtractedVoiceDraft } from './voice-intake.ts';

export const TOTAL_EXTRACT_DEADLINE_MS = 26_000;
export const PRIMARY_LUNA_EXTRACT_BUDGET_MS = 12_000;
export const PRIMARY_SARVAM_EXTRACT_BUDGET_MS = 14_000;
export const MIN_EXTRACT_FALLBACK_BUDGET_MS = 3_000;

export class VoiceExtractConfigError extends SarvamConfigError {
  readonly code = 'VOICE_NOT_CONFIGURED';

  constructor(
    message = 'Voice translation and ticket extraction are not configured yet on this server. Your transcript is preserved — you can review or complete the ticket manually.'
  ) {
    super(message);
    this.name = 'VoiceExtractConfigError';
  }
}

export class VoiceExtractUpstreamError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code = 'EXTRACT_UPSTREAM_ERROR') {
    super(message);
    this.name = 'VoiceExtractUpstreamError';
    this.status = status;
    this.code = code;
  }
}

function toExtractUpstreamError(err: unknown): VoiceExtractUpstreamError {
  if (err instanceof VoiceExtractUpstreamError) {
    return err;
  }
  if (err instanceof ExplabsUpstreamError) {
    return new VoiceExtractUpstreamError(err.status, err.message, err.code);
  }
  if (err instanceof SarvamUpstreamError) {
    return new VoiceExtractUpstreamError(err.status, err.message, err.code);
  }
  return new VoiceExtractUpstreamError(
    502,
    'Could not extract ticket details right now. Your transcript is preserved — you can retry or fill the form manually.',
    'EXTRACT_UPSTREAM_ERROR'
  );
}

/**
 * Translates (when needed) and extracts a structured tailoring ticket draft.
 * Primary: Experiential Labs `gpt-6-luna` (when EXPLABS_API_KEY is configured).
 * Fallback: Sarvam translation + text extraction (when SARVAM_API_KEY is configured).
 * Manual entry remains available whenever neither provider is configured or reachable.
 */
export async function extractTicketDraftWithFallback(params: {
  transcript: string;
  spokenLanguageCode: string;
  ownerLanguage: SupportedLanguage;
  timezone: string;
  capturedAt: string;
  totalDeadlineMs?: number;
  lunaBudgetMs?: number;
  sarvamBudgetMs?: number;
  explabsApiKey?: string;
  sarvamApiKey?: string;
  fetchImpl?: typeof fetch;
  lunaExtractImpl?: typeof extractAlterationWithLuna;
}): Promise<ExtractedVoiceDraft> {
  const explabsKey = getExplabsApiKey(params.explabsApiKey);
  const sarvamKey = (
    params.sarvamApiKey !== undefined ? params.sarvamApiKey : process.env.SARVAM_API_KEY
  )?.trim();

  const hasExplabs = Boolean(explabsKey);
  const hasSarvam = Boolean(sarvamKey);

  if (!hasExplabs && !hasSarvam) {
    throw new VoiceExtractConfigError();
  }

  const totalDeadlineMs = params.totalDeadlineMs ?? TOTAL_EXTRACT_DEADLINE_MS;
  const deadlineAt = Date.now() + totalDeadlineMs;
  const needsTranslation = shouldTranslateForOwner({
    transcript: params.transcript,
    spokenLanguageCode: params.spokenLanguageCode,
    ownerLanguage: params.ownerLanguage,
  });

  let primaryError: unknown = null;

  // Tier 1: Experiential Labs gpt-6-luna gateway (text-only transcript, never raw audio or auth tokens)
  if (hasExplabs && explabsKey) {
    const lunaBudgetMs = hasSarvam
      ? Math.min(params.lunaBudgetMs ?? PRIMARY_LUNA_EXTRACT_BUDGET_MS, totalDeadlineMs)
      : totalDeadlineMs;
    const lunaRunner = params.lunaExtractImpl ?? extractAlterationWithLuna;

    try {
      return await lunaRunner({
        originalTranscript: params.transcript,
        spokenLanguageCode: params.spokenLanguageCode,
        ownerLanguage: params.ownerLanguage,
        needsTranslation,
        timezone: params.timezone,
        capturedAt: params.capturedAt,
        timeoutMs: lunaBudgetMs,
        apiKey: explabsKey,
        fetchImpl: params.fetchImpl,
      });
    } catch (err) {
      if (err instanceof ExplabsConfigError && !hasSarvam) {
        throw new VoiceExtractConfigError(err.message);
      }
      primaryError = err;
      if (!hasSarvam) {
        throw toExtractUpstreamError(err);
      }
    }
  }

  // Tier 2: Sarvam translation + text extraction fallback
  if (hasSarvam && sarvamKey) {
    const remainingBeforeSarvam = deadlineAt - Date.now();
    if (remainingBeforeSarvam < MIN_EXTRACT_FALLBACK_BUDGET_MS) {
      throw new VoiceExtractUpstreamError(
        504,
        'Ticket extraction took too long to respond. Your transcript is preserved — retry or edit manually.',
        'UPSTREAM_TIMEOUT'
      );
    }

    const sarvamBudgetMs = Math.min(
      params.sarvamBudgetMs ?? PRIMARY_SARVAM_EXTRACT_BUDGET_MS,
      remainingBeforeSarvam
    );
    const sarvamDeadlineAt = Date.now() + sarvamBudgetMs;

    let translatedText = params.transcript;
    let resolvedSpokenCode = params.spokenLanguageCode;
    let wasTranslated = false;

    if (needsTranslation) {
      const translateBudgetMs = Math.max(
        1_500,
        Math.min(7_000, Math.floor(sarvamBudgetMs * 0.45))
      );
      try {
        const translation = await translateTextWithSarvam({
          text: params.transcript,
          sourceLanguageCode: params.spokenLanguageCode,
          targetOwnerLanguage: params.ownerLanguage,
          apiKey: sarvamKey,
          timeoutMs: translateBudgetMs,
          fetchImpl: params.fetchImpl,
        });
        translatedText = translation.translatedText;
        if (translation.sourceLanguageCode) {
          resolvedSpokenCode = translation.sourceLanguageCode;
        }
        wasTranslated =
          translatedText.trim().toLowerCase() !== params.transcript.trim().toLowerCase();
      } catch {
        // Keep verbatim original transcript if translation fails transiently
        translatedText = params.transcript;
        wasTranslated = false;
      }
    }

    const extractRemainingMs = Math.max(1_000, sarvamDeadlineAt - Date.now());
    try {
      return await extractAlterationWithSarvam({
        originalTranscript: params.transcript,
        translatedText,
        spokenLanguageCode: resolvedSpokenCode,
        ownerLanguage: params.ownerLanguage,
        wasTranslated,
        timezone: params.timezone,
        capturedAt: params.capturedAt,
        apiKey: sarvamKey,
        timeoutMs: extractRemainingMs,
        fetchImpl: params.fetchImpl,
      });
    } catch (err) {
      throw toExtractUpstreamError(err);
    }
  }

  throw primaryError ? toExtractUpstreamError(primaryError) : new VoiceExtractConfigError();
}
