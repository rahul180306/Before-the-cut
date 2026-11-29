import {
  SarvamConfigError,
  SarvamUpstreamError,
  transcribeAudioWithSarvam,
} from './sarvam-server.ts';
import {
  fileExtensionForAudioMime,
  MAX_TRANSCRIPT_CHARS,
  type SarvamSttLanguageCode,
} from './voice-intake.ts';

export const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const GROQ_STT_MODEL = 'whisper-large-v3-turbo';
export const TOTAL_TRANSCRIBE_DEADLINE_MS = 22_000;
export const PRIMARY_SARVAM_BUDGET_WITH_FALLBACK_MS = 12_000;
export const MIN_FALLBACK_BUDGET_MS = 2_500;

const GROQ_ISO_LANGUAGE_MAP: Record<Exclude<SarvamSttLanguageCode, 'unknown'>, string> = {
  'ta-IN': 'ta',
  'en-IN': 'en',
  'hi-IN': 'hi',
  'ml-IN': 'ml',
  'te-IN': 'te',
  'kn-IN': 'kn',
  'bn-IN': 'bn',
};

export class TranscriptionConfigError extends Error {
  readonly status = 503;
  readonly code = 'TRANSCRIPTION_NOT_CONFIGURED';

  constructor(
    message = 'Voice transcription is not configured yet on this server. You can continue typing, pasting, or dictating manually below.'
  ) {
    super(message);
    this.name = 'TranscriptionConfigError';
  }
}

export class TranscriptionUpstreamError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code = 'TRANSCRIPTION_UPSTREAM_ERROR') {
    super(message);
    this.name = 'TranscriptionUpstreamError';
    this.status = status;
    this.code = code;
  }
}

export function mapSttLocaleToGroqIsoLanguage(
  languageCode: SarvamSttLanguageCode
): string | null {
  if (languageCode === 'unknown') {
    return null;
  }
  return GROQ_ISO_LANGUAGE_MAP[languageCode] ?? null;
}

export function sanitizeAudioFileName(
  rawName: string | undefined,
  mimeType: string
): string {
  const ext = fileExtensionForAudioMime(mimeType);
  if (!rawName || typeof rawName !== 'string') {
    return `customer-instruction.${ext}`;
  }
  // Keep only the base filename and strip control/header-breaking characters
  const base = rawName.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 80);

  if (!cleaned) {
    return `customer-instruction.${ext}`;
  }
  return /\.[a-zA-Z0-9]{2,5}$/.test(cleaned) ? cleaned : `${cleaned}.${ext}`;
}

export async function transcribeAudioWithGroq(params: {
  audioBuffer: ArrayBuffer;
  mimeType: string;
  fileName?: string;
  languageCode: SarvamSttLanguageCode;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  apiKey?: string;
}): Promise<{ transcript: string; detectedLanguageCode: string }> {
  const apiKey = (params.apiKey ?? process.env.GROQ_API_KEY)?.trim();
  if (!apiKey) {
    throw new TranscriptionConfigError();
  }

  const safeFileName = sanitizeAudioFileName(params.fileName, params.mimeType);
  const blob = new Blob([params.audioBuffer], { type: params.mimeType });
  const formData = new FormData();
  formData.append('file', blob, safeFileName);
  formData.append('model', GROQ_STT_MODEL);
  formData.append('temperature', '0');
  formData.append('response_format', 'json');

  const isoLanguage = mapSttLocaleToGroqIsoLanguage(params.languageCode);
  if (isoLanguage) {
    formData.append('language', isoLanguage);
  }

  const timeoutMs = Math.max(1_000, params.timeoutMs ?? TOTAL_TRANSCRIBE_DEADLINE_MS);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await (params.fetchImpl ?? fetch)(GROQ_TRANSCRIBE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new TranscriptionUpstreamError(
        504,
        'Voice transcription took too long to respond. Please try again or type the instruction below.',
        'UPSTREAM_TIMEOUT'
      );
    }
    throw new TranscriptionUpstreamError(
      502,
      'Could not reach transcription services right now. Please try again or enter details manually.',
      'GROQ_NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 401 || response.status === 403) {
    throw new TranscriptionUpstreamError(
      502,
      'Transcription service rejected the configured server credentials. You can still type or dictate below.',
      'GROQ_AUTH_ERROR'
    );
  }

  if (response.status === 429) {
    throw new TranscriptionUpstreamError(
      429,
      'Voice transcription is temporarily rate-limited. Wait a moment or type the instruction below.',
      'RATE_LIMITED'
    );
  }

  if (!response.ok) {
    throw new TranscriptionUpstreamError(
      502,
      'Could not transcribe this recording right now. Please try a short, clear clip or type below.',
      'GROQ_UPSTREAM_ERROR'
    );
  }

  let data: { text?: unknown };
  try {
    data = (await response.json()) as { text?: unknown };
  } catch {
    throw new TranscriptionUpstreamError(
      502,
      'Transcription service returned an invalid response. Please try again or type below.',
      'GROQ_INVALID_JSON'
    );
  }

  const transcript =
    typeof data?.text === 'string'
      ? data.text.trim().slice(0, MAX_TRANSCRIPT_CHARS)
      : '';

  if (!transcript) {
    throw new TranscriptionUpstreamError(
      422,
      'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
      'NO_SPEECH_DETECTED'
    );
  }

  // Keep language metadata compatible with downstream extraction without inventing a detected language.
  // Explicit source locale stays intact; auto-detect stays 'unknown' because Groq json format returns text only.
  return {
    transcript,
    detectedLanguageCode: params.languageCode,
  };
}

function getUpstreamStatus(err: unknown): number | null {
  if (
    err instanceof SarvamUpstreamError ||
    err instanceof TranscriptionUpstreamError
  ) {
    return err.status;
  }
  return null;
}

function toTranscriptionUpstreamError(err: unknown): TranscriptionUpstreamError {
  if (err instanceof TranscriptionUpstreamError) {
    return err;
  }
  if (err instanceof SarvamUpstreamError) {
    return new TranscriptionUpstreamError(err.status, err.message, err.code);
  }
  return new TranscriptionUpstreamError(
    502,
    'Could not transcribe this recording right now. Please try again or enter the instruction manually below.',
    'TRANSCRIPTION_UPSTREAM_ERROR'
  );
}

/**
 * Transcribes short voice clips with Sarvam Saaras primary and Groq Whisper fallback.
 */
export async function transcribeAudioWithFallback(params: {
  audioBuffer: ArrayBuffer;
  mimeType: string;
  fileName?: string;
  languageCode: SarvamSttLanguageCode;
  totalDeadlineMs?: number;
  sarvamPrimaryBudgetMs?: number;
  fetchImpl?: typeof fetch;
  sarvamApiKey?: string;
  groqApiKey?: string;
}): Promise<{ transcript: string; detectedLanguageCode: string }> {
  const sarvamKey = (
    params.sarvamApiKey !== undefined ? params.sarvamApiKey : process.env.SARVAM_API_KEY
  )?.trim();
  const groqKey = (
    params.groqApiKey !== undefined ? params.groqApiKey : process.env.GROQ_API_KEY
  )?.trim();

  const hasSarvam = Boolean(sarvamKey);
  const hasGroq = Boolean(groqKey);

  if (!hasSarvam && !hasGroq) {
    throw new SarvamConfigError(
      'Voice transcription is not configured yet on this server. You can continue typing, pasting, or dictating manually below.'
    );
  }

  const totalDeadlineMs = params.totalDeadlineMs ?? TOTAL_TRANSCRIBE_DEADLINE_MS;
  const deadlineAt = Date.now() + totalDeadlineMs;
  const safeFileName = sanitizeAudioFileName(params.fileName, params.mimeType);

  let lastError: unknown = null;
  const noSpeechErrors: TranscriptionUpstreamError[] = [];
  let attemptedCount = 0;

  // Tier 1: Sarvam Saaras (primary for Tamil / Indian languages & codemix)
  if (hasSarvam && sarvamKey) {
    attemptedCount += 1;
    const primaryTimeoutMs = hasGroq
      ? Math.min(
          params.sarvamPrimaryBudgetMs ?? PRIMARY_SARVAM_BUDGET_WITH_FALLBACK_MS,
          totalDeadlineMs
        )
      : totalDeadlineMs;

    try {
      const sarvamResult = await transcribeAudioWithSarvam({
        audioBuffer: params.audioBuffer,
        mimeType: params.mimeType,
        fileName: safeFileName,
        languageCode: params.languageCode,
        timeoutMs: primaryTimeoutMs,
        fetchImpl: params.fetchImpl,
        apiKey: sarvamKey,
      });

      if (sarvamResult.transcript.trim()) {
        return sarvamResult;
      }

      const emptyErr = new SarvamUpstreamError(
        422,
        'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
        'NO_SPEECH_DETECTED'
      );
      lastError = emptyErr;
      noSpeechErrors.push(toTranscriptionUpstreamError(emptyErr));
    } catch (err) {
      lastError = err;
      if (getUpstreamStatus(err) === 422) {
        noSpeechErrors.push(toTranscriptionUpstreamError(err));
      }
    }

    if (!hasGroq) {
      throw lastError;
    }
  }

  // Tier 2: Groq Whisper fallback
  if (hasGroq && groqKey) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < MIN_FALLBACK_BUDGET_MS) {
      throw new TranscriptionUpstreamError(
        504,
        'Voice transcription took too long to respond. Please try again or type the instruction below.',
        'UPSTREAM_TIMEOUT'
      );
    }

    attemptedCount += 1;

    try {
      const groqResult = await transcribeAudioWithGroq({
        audioBuffer: params.audioBuffer,
        mimeType: params.mimeType,
        fileName: safeFileName,
        languageCode: params.languageCode,
        timeoutMs: remainingMs,
        fetchImpl: params.fetchImpl,
        apiKey: groqKey,
      });

      if (groqResult.transcript.trim()) {
        return groqResult;
      }

      const emptyErr = new TranscriptionUpstreamError(
        422,
        'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
        'NO_SPEECH_DETECTED'
      );
      lastError = emptyErr;
      noSpeechErrors.push(emptyErr);
    } catch (err) {
      lastError = err;
      if (getUpstreamStatus(err) === 422) {
        noSpeechErrors.push(toTranscriptionUpstreamError(err));
      }
    }
  }

  // If every attempted provider agreed no speech was detected, surface 422 clearly
  if (noSpeechErrors.length > 0 && noSpeechErrors.length === attemptedCount) {
    throw noSpeechErrors[noSpeechErrors.length - 1];
  }

  if (lastError) {
    throw toTranscriptionUpstreamError(lastError);
  }

  throw new TranscriptionConfigError();
}
