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

  constructor(
    message = 'Voice transcription is not configured yet on this server. You can continue typing, pasting, or dictating manually below.'
  ) {
    super(message);
    this.name = 'TranscriptionConfigError';
  }
}

export class TranscriptionUpstreamError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TranscriptionUpstreamError';
    this.status = status;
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
        'Voice transcription took too long to respond. Please try again or type the instruction below.'
      );
    }
    throw new TranscriptionUpstreamError(
      502,
      'Could not reach transcription services right now. Please try again or enter details manually.'
    );
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 401 || response.status === 403) {
    throw new TranscriptionUpstreamError(
      502,
      'Transcription service rejected the configured server credentials. You can still type or dictate below.'
    );
  }

  if (response.status === 429) {
    throw new TranscriptionUpstreamError(
      429,
      'Voice transcription is temporarily rate-limited. Wait a moment or type the instruction below.'
    );
  }

  if (!response.ok) {
    throw new TranscriptionUpstreamError(
      502,
      'Could not transcribe this recording right now. Please try a short, clear clip or type below.'
    );
  }

  let data: { text?: unknown };
  try {
    data = (await response.json()) as { text?: unknown };
  } catch {
    throw new TranscriptionUpstreamError(
      502,
      'Transcription service returned an invalid response. Please try again or type below.'
    );
  }

  const transcript =
    typeof data?.text === 'string'
      ? data.text.trim().slice(0, MAX_TRANSCRIPT_CHARS)
      : '';

  if (!transcript) {
    throw new TranscriptionUpstreamError(
      422,
      'No clear speech was detected in that clip. Try speaking closer to the mic or type below.'
    );
  }

  // Keep language metadata compatible with downstream extraction without inventing a detected language.
  // Explicit source locale stays intact; auto-detect stays 'unknown' because Groq json format returns text only.
  return {
    transcript,
    detectedLanguageCode: params.languageCode,
  };
}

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

  let primaryError: unknown = null;

  if (hasSarvam && sarvamKey) {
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

      primaryError = new SarvamUpstreamError(
        422,
        'No clear speech was detected in that clip. Try speaking closer to the mic or type below.'
      );
    } catch (err) {
      primaryError = err;
    }

    if (!hasGroq) {
      throw primaryError;
    }
  }

  if (hasGroq && groqKey) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < MIN_FALLBACK_BUDGET_MS) {
      throw new TranscriptionUpstreamError(
        504,
        'Voice transcription took too long to respond. Please try again or type the instruction below.'
      );
    }

    try {
      return await transcribeAudioWithGroq({
        audioBuffer: params.audioBuffer,
        mimeType: params.mimeType,
        fileName: safeFileName,
        languageCode: params.languageCode,
        timeoutMs: remainingMs,
        fetchImpl: params.fetchImpl,
        apiKey: groqKey,
      });
    } catch (fallbackErr) {
      if (
        fallbackErr instanceof TranscriptionUpstreamError &&
        primaryError instanceof SarvamUpstreamError &&
        primaryError.status === 422 &&
        fallbackErr.status === 422
      ) {
        throw fallbackErr;
      }
      if (fallbackErr instanceof TranscriptionUpstreamError) {
        throw fallbackErr;
      }
      throw new TranscriptionUpstreamError(
        502,
        'Could not transcribe this recording right now. Please try again or enter the instruction manually below.'
      );
    }
  }

  throw primaryError ?? new TranscriptionConfigError();
}
