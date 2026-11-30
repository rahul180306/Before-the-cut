import {
  SarvamConfigError,
  SarvamUpstreamError,
  transcribeAudioWithSarvam,
} from './sarvam-server.ts';
import {
  GEMINI_TRANSCRIBE_MODEL,
  GeminiAudioConfigError,
  GeminiAudioUpstreamError,
  transcribeAudioWithGemini,
} from './gemini-audio-server.ts';
import {
  fileExtensionForAudioMime,
  MAX_TRANSCRIPT_CHARS,
  type SarvamSttLanguageCode,
} from './voice-intake.ts';

export type VoiceSttProviderChoice = 'auto' | 'sarvam' | 'gemini' | 'groq';
export type ResolvedVoiceSttProvider = 'sarvam' | 'gemini-3.5-transcribe' | 'groq';

const VALID_PROVIDER_CHOICES: ReadonlySet<VoiceSttProviderChoice> = new Set([
  'auto',
  'sarvam',
  'gemini',
  'groq',
]);

export function isValidVoiceSttProviderChoice(raw: unknown): raw is VoiceSttProviderChoice {
  if (typeof raw !== 'string') return false;
  return VALID_PROVIDER_CHOICES.has(raw.trim().toLowerCase() as VoiceSttProviderChoice);
}

export function assertValidVoiceSttProviderChoice(params?: {
  requestProvider?: unknown;
  envProvider?: string | undefined;
}): {
  choice: VoiceSttProviderChoice;
  source: 'request' | 'env' | 'default';
} {
  if (typeof params?.requestProvider === 'string' && params.requestProvider.trim()) {
    const cleanReq = params.requestProvider.trim().toLowerCase() as VoiceSttProviderChoice;
    if (VALID_PROVIDER_CHOICES.has(cleanReq)) {
      return { choice: cleanReq, source: 'request' };
    }
    throw new TranscriptionConfigError(
      'Unsupported speech recognition provider. Choose auto, gemini, sarvam, or groq.',
      'INVALID_STT_PROVIDER',
      400
    );
  }

  const rawEnv =
    params && 'envProvider' in params ? params.envProvider : process.env.VOICE_STT_PROVIDER;
  const cleanEnv = (rawEnv ?? '').trim().toLowerCase();
  if (!cleanEnv) {
    return { choice: 'auto', source: 'default' };
  }
  if (VALID_PROVIDER_CHOICES.has(cleanEnv as VoiceSttProviderChoice)) {
    return { choice: cleanEnv as VoiceSttProviderChoice, source: 'env' };
  }
  throw new TranscriptionConfigError(
    'Invalid VOICE_STT_PROVIDER server configuration. Leave VOICE_STT_PROVIDER unset for automatic mode or set it to auto, gemini, sarvam, or groq.',
    'INVALID_STT_PROVIDER_CONFIG',
    503
  );
}

export function resolveVoiceSttProviderChoice(params?: {
  requestProvider?: unknown;
  envProvider?: string | undefined;
}): {
  choice: VoiceSttProviderChoice;
  source: 'request' | 'env' | 'default';
  invalidEnvValue: boolean;
} {
  if (typeof params?.requestProvider === 'string' && params.requestProvider.trim()) {
    const cleanReq = params.requestProvider.trim().toLowerCase() as VoiceSttProviderChoice;
    if (VALID_PROVIDER_CHOICES.has(cleanReq)) {
      return { choice: cleanReq, source: 'request', invalidEnvValue: false };
    }
  }

  const rawEnv =
    params && 'envProvider' in params ? params.envProvider : process.env.VOICE_STT_PROVIDER;
  const cleanEnv = (rawEnv ?? '').trim().toLowerCase();
  if (!cleanEnv) {
    return { choice: 'auto', source: 'default', invalidEnvValue: false };
  }
  if (VALID_PROVIDER_CHOICES.has(cleanEnv as VoiceSttProviderChoice)) {
    return {
      choice: cleanEnv as VoiceSttProviderChoice,
      source: 'env',
      invalidEnvValue: false,
    };
  }
  return { choice: 'auto', source: 'default', invalidEnvValue: true };
}

export function parseVoiceSttProviderChoice(
  raw: unknown,
  envProvider?: string | undefined
): VoiceSttProviderChoice {
  return resolveVoiceSttProviderChoice(
    envProvider !== undefined
      ? { requestProvider: raw, envProvider }
      : { requestProvider: raw }
  ).choice;
}

export const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const GROQ_STT_MODEL = 'whisper-large-v3-turbo';
export const TOTAL_TRANSCRIBE_DEADLINE_MS = 22_000;
export const PRIMARY_SARVAM_BUDGET_WITH_FALLBACK_MS = 11_000;
export const GEMINI_STT_BUDGET_WITH_FALLBACK_MS = 10_000;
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
  readonly status: number;
  readonly code: string;

  constructor(
    message = 'Voice transcription is not configured yet on this server. You can continue typing, pasting, or dictating manually below.',
    code = 'TRANSCRIPTION_NOT_CONFIGURED',
    status = 503
  ) {
    super(message);
    this.name = 'TranscriptionConfigError';
    this.code = code;
    this.status = status;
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
    err instanceof TranscriptionUpstreamError ||
    err instanceof GeminiAudioUpstreamError
  ) {
    return err.status;
  }
  return null;
}

function toTranscriptionUpstreamError(err: unknown): TranscriptionUpstreamError {
  if (err instanceof TranscriptionUpstreamError) {
    return err;
  }
  if (err instanceof SarvamUpstreamError || err instanceof GeminiAudioUpstreamError) {
    return new TranscriptionUpstreamError(err.status, err.message, err.code);
  }
  return new TranscriptionUpstreamError(
    502,
    'Could not transcribe this recording right now. Please try again or enter the instruction manually below.',
    'TRANSCRIPTION_UPSTREAM_ERROR'
  );
}

type InternalProviderKey = 'sarvam' | 'gemini' | 'groq';

function resolveProviderOrder(preferred: VoiceSttProviderChoice): InternalProviderKey[] {
  switch (preferred) {
    case 'sarvam':
      return ['sarvam', 'gemini', 'groq'];
    case 'groq':
      return ['groq', 'sarvam', 'gemini'];
    case 'gemini':
    case 'auto':
    default:
      // Default 'auto': prefer verified Gemini 3.5 Transcribe when GEMINI_API_KEY exists,
      // then preserve the existing Sarvam -> Groq fallback chain.
      return ['gemini', 'sarvam', 'groq'];
  }
}

/**
 * Transcribes short voice clips with explicit server-side provider selection and fallback
 * across Sarvam Saaras, Google Gemini 3.5 Transcribe (`gemini-3.5-transcribe`), and Groq Whisper.
 */
export async function transcribeAudioWithFallback(params: {
  audioBuffer: ArrayBuffer;
  mimeType: string;
  fileName?: string;
  languageCode: SarvamSttLanguageCode;
  preferredProvider?: VoiceSttProviderChoice;
  envProvider?: string | undefined;
  totalDeadlineMs?: number;
  sarvamPrimaryBudgetMs?: number;
  fetchImpl?: typeof fetch;
  sarvamApiKey?: string;
  geminiApiKey?: string;
  groqApiKey?: string;
  geminiTranscribeImpl?: typeof transcribeAudioWithGemini;
  sarvamTranscribeImpl?: typeof transcribeAudioWithSarvam;
  groqTranscribeImpl?: typeof transcribeAudioWithGroq;
}): Promise<{
  transcript: string;
  detectedLanguageCode: string;
  provider: ResolvedVoiceSttProvider;
}> {
  // Validate explicit request override or optional VOICE_STT_PROVIDER BEFORE any upstream call
  const { choice: preferred } = assertValidVoiceSttProviderChoice({
    requestProvider: params.preferredProvider,
    ...('envProvider' in params ? { envProvider: params.envProvider } : {}),
  });

  const sarvamKey = (
    params.sarvamApiKey !== undefined ? params.sarvamApiKey : process.env.SARVAM_API_KEY
  )?.trim();
  const groqKey = (
    params.groqApiKey !== undefined ? params.groqApiKey : process.env.GROQ_API_KEY
  )?.trim();
  const geminiKey = (
    params.geminiApiKey !== undefined
      ? params.geminiApiKey
      : params.sarvamApiKey !== undefined && params.groqApiKey !== undefined
        ? ''
        : process.env.GEMINI_API_KEY
  )?.trim();

  const hasSarvam = Boolean(sarvamKey);
  const hasGemini = Boolean(geminiKey);
  const hasGroq = Boolean(groqKey);

  if (!hasSarvam && !hasGemini && !hasGroq) {
    throw new SarvamConfigError(
      'Voice transcription is not configured yet on this server. You can continue typing, pasting, or dictating manually below.'
    );
  }

  const ordered = resolveProviderOrder(preferred).filter((p) => {
    if (p === 'sarvam') return hasSarvam;
    if (p === 'gemini') return hasGemini;
    return hasGroq;
  });

  const totalDeadlineMs = params.totalDeadlineMs ?? TOTAL_TRANSCRIBE_DEADLINE_MS;
  const deadlineAt = Date.now() + totalDeadlineMs;
  const safeFileName = sanitizeAudioFileName(params.fileName, params.mimeType);

  let lastError: unknown = null;
  const noSpeechErrors: TranscriptionUpstreamError[] = [];
  let attemptedCount = 0;

  for (let i = 0; i < ordered.length; i += 1) {
    const providerKey = ordered[i];
    const hasRemainingFallback = i < ordered.length - 1;
    const remainingMs = deadlineAt - Date.now();

    if (attemptedCount > 0 && remainingMs < MIN_FALLBACK_BUDGET_MS) {
      throw new TranscriptionUpstreamError(
        504,
        'Voice transcription took too long to respond. Please try again or type the instruction below.',
        'UPSTREAM_TIMEOUT'
      );
    }

    const budgetMs = hasRemainingFallback
      ? Math.min(
          providerKey === 'sarvam'
            ? (params.sarvamPrimaryBudgetMs ?? PRIMARY_SARVAM_BUDGET_WITH_FALLBACK_MS)
            : GEMINI_STT_BUDGET_WITH_FALLBACK_MS,
          Math.max(MIN_FALLBACK_BUDGET_MS, remainingMs)
        )
      : Math.max(MIN_FALLBACK_BUDGET_MS, remainingMs);

    attemptedCount += 1;

    try {
      if (providerKey === 'sarvam' && sarvamKey) {
        const sarvamFn = params.sarvamTranscribeImpl ?? transcribeAudioWithSarvam;
        const res = await sarvamFn({
          audioBuffer: params.audioBuffer,
          mimeType: params.mimeType,
          fileName: safeFileName,
          languageCode: params.languageCode,
          timeoutMs: budgetMs,
          fetchImpl: params.fetchImpl,
          apiKey: sarvamKey,
        });
        if (res.transcript.trim()) {
          return { ...res, provider: 'sarvam' };
        }
        const emptyErr = new SarvamUpstreamError(
          422,
          'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
          'NO_SPEECH_DETECTED'
        );
        lastError = emptyErr;
        noSpeechErrors.push(toTranscriptionUpstreamError(emptyErr));
      } else if (providerKey === 'gemini') {
        const geminiFn = params.geminiTranscribeImpl ?? transcribeAudioWithGemini;
        const res = await geminiFn({
          audioBuffer: params.audioBuffer,
          mimeType: params.mimeType,
          languageCode: params.languageCode,
          timeoutMs: budgetMs,
          apiKey: geminiKey,
        });
        if (res.transcript.trim()) {
          return { ...res, provider: GEMINI_TRANSCRIBE_MODEL };
        }
        const emptyErr = new GeminiAudioUpstreamError(
          422,
          'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
          'NO_SPEECH_DETECTED'
        );
        lastError = emptyErr;
        noSpeechErrors.push(toTranscriptionUpstreamError(emptyErr));
      } else if (providerKey === 'groq' && groqKey) {
        const groqFn = params.groqTranscribeImpl ?? transcribeAudioWithGroq;
        const res = await groqFn({
          audioBuffer: params.audioBuffer,
          mimeType: params.mimeType,
          fileName: safeFileName,
          languageCode: params.languageCode,
          timeoutMs: budgetMs,
          fetchImpl: params.fetchImpl,
          apiKey: groqKey,
        });
        if (res.transcript.trim()) {
          return { ...res, provider: 'groq' };
        }
        const emptyErr = new TranscriptionUpstreamError(
          422,
          'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
          'NO_SPEECH_DETECTED'
        );
        lastError = emptyErr;
        noSpeechErrors.push(emptyErr);
      }
    } catch (err) {
      if (err instanceof GeminiAudioConfigError && hasRemainingFallback) {
        lastError = err;
        continue;
      }
      lastError = err;
      if (getUpstreamStatus(err) === 422) {
        noSpeechErrors.push(toTranscriptionUpstreamError(err));
      }
      if (!hasRemainingFallback) {
        if (ordered.length === 1 && err instanceof SarvamUpstreamError) {
          throw err;
        }
      }
    }
  }

  // If every attempted provider agreed no speech was detected, surface 422 clearly
  if (noSpeechErrors.length > 0 && noSpeechErrors.length === attemptedCount) {
    throw noSpeechErrors[noSpeechErrors.length - 1];
  }

  if (lastError) {
    if (ordered.length === 1 && lastError instanceof SarvamUpstreamError) {
      throw lastError;
    }
    throw toTranscriptionUpstreamError(lastError);
  }

  throw new TranscriptionConfigError();
}
