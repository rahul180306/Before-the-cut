import { GoogleGenAI, Modality } from '@google/genai';
import { getLanguageDisplayLabel, type OwnerLanguageChoice } from './voice-intake.ts';
import type { SupportedLanguage } from './types.ts';

export const GEMINI_LIVE_MODEL = 'gemini-3.8-live';
export const GEMINI_LIVE_API_VERSION = 'v1alpha' as const;
export const GEMINI_LIVE_WS_BASE_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';
export const GEMINI_LIVE_SESSION_TTL_MS = 10 * 60 * 1000;
export const GEMINI_LIVE_NEW_SESSION_WINDOW_MS = 2 * 60 * 1000;
export const GEMINI_LIVE_TOKEN_TIMEOUT_MS = 10_000;

export class GeminiLiveConfigError extends Error {
  readonly status = 503;
  readonly code = 'GEMINI_LIVE_NOT_CONFIGURED';

  constructor(
    message = 'Live voice conversation is not configured on this server. You can still record clips or type below.'
  ) {
    super(message);
    this.name = 'GeminiLiveConfigError';
  }
}

export class GeminiLiveUpstreamError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    status: number,
    message: string,
    code = 'GEMINI_LIVE_UPSTREAM_ERROR'
  ) {
    super(message);
    this.name = 'GeminiLiveUpstreamError';
    this.status = status;
    this.code = code;
  }
}

export function buildLiveIntakeSystemInstruction(params: {
  ownerLanguage?: OwnerLanguageChoice | SupportedLanguage;
  spokenLanguageCode?: string;
}): string {
  const langHint =
    params.spokenLanguageCode && params.spokenLanguageCode !== 'unknown'
      ? `The counter is currently using ${getLanguageDisplayLabel(params.spokenLanguageCode)} (${params.spokenLanguageCode}), though speakers may switch naturally between Indian languages and English.`
      : 'Speakers may use Tamil, English, Hindi, Telugu, Kannada, Malayalam, Bengali, or code-switched speech.';
  const replyPref =
    params.ownerLanguage && params.ownerLanguage !== 'en'
      ? `Keep spoken acknowledgements brief and natural in ${getLanguageDisplayLabel(`${params.ownerLanguage}-IN`)} or the language the speaker just used.`
      : 'Reply briefly in the same language the speaker just used.';

  return [
    'You are the live counter intake assistant inside Before the Cut, a tailoring alteration shop app.',
    langHint,
    replyPref,
    'Rules:',
    '1. Listen to the shopkeeper and customer and respond in 1 short sentence to confirm what you heard or ask ONE clear question if a core tailoring detail is missing or ambiguous (garment, requested alteration, exact measurement + unit, or cut vs fold method).',
    '2. NEVER invent, guess, or round measurements, fractions, units, cut instructions, or pickup dates.',
    '3. Preserve exact numbers, fractions (such as half an inch / 1/2 inch / quarter inch), and negations (such as "do not cut" or "வெட்ட வேண்டாம்") faithfully.',
    '4. Do not invent customer names or promise completion times.',
  ].join('\n');
}

function getGeminiApiKey(overrideKey?: string): string {
  const key = (overrideKey !== undefined ? overrideKey : process.env.GEMINI_API_KEY)?.trim() ?? '';
  if (!key) {
    throw new GeminiLiveConfigError();
  }
  return key;
}

function mapGeminiTokenError(err: unknown): GeminiLiveUpstreamError {
  if (err instanceof GeminiLiveUpstreamError) return err;
  const rec = (err && typeof err === 'object' ? (err as Record<string, unknown>) : {}) as Record<
    string,
    unknown
  >;
  const rawStatus = typeof rec['status'] === 'number' ? rec['status'] : undefined;
  const rawMsg = typeof rec['message'] === 'string' ? rec['message'].toLowerCase() : '';

  if (rawStatus === 401 || rawStatus === 403 || /api_key_invalid|permission_denied/.test(rawMsg)) {
    return new GeminiLiveUpstreamError(
      502,
      'Live voice conversation could not authenticate with the server Gemini key. Use clip recording or Type instead.',
      'GEMINI_LIVE_AUTH_ERROR'
    );
  }
  if (rawStatus === 429 || /resource_exhausted|quota|rate limit/.test(rawMsg)) {
    return new GeminiLiveUpstreamError(
      429,
      'Live voice conversation is temporarily rate-limited. Wait a moment or use clip recording instead.',
      'RATE_LIMITED'
    );
  }
  if (rawStatus === 404 || /not_found|model.*not found/.test(rawMsg)) {
    return new GeminiLiveUpstreamError(
      502,
      'Live voice conversation model is unavailable on this server key right now.',
      'GEMINI_MODEL_UNAVAILABLE'
    );
  }
  return new GeminiLiveUpstreamError(
    502,
    'Could not start a live voice session right now. Use clip recording or Type instead.',
    'GEMINI_LIVE_UPSTREAM_ERROR'
  );
}

export interface IssuedGeminiLiveToken {
  token: string;
  model: string;
  wsUrl: string;
  apiVersion: 'v1alpha';
  expiresAt: string;
  newSessionExpiresAt: string;
}

export async function issueGeminiLiveToken(options: {
  ownerLanguage?: OwnerLanguageChoice | SupportedLanguage;
  spokenLanguageCode?: string;
  apiKey?: string;
  nowMs?: number;
  createTokenImpl?: (params: {
    apiKey: string;
    systemInstruction: string;
    expireTime: string;
    newSessionExpireTime: string;
  }) => Promise<{ name?: string }>;
}): Promise<IssuedGeminiLiveToken> {
  const apiKey = getGeminiApiKey(options.apiKey);
  const now = options.nowMs ?? Date.now();
  const expireTime = new Date(now + GEMINI_LIVE_SESSION_TTL_MS).toISOString();
  const newSessionExpireTime = new Date(now + GEMINI_LIVE_NEW_SESSION_WINDOW_MS).toISOString();
  const systemInstruction = buildLiveIntakeSystemInstruction({
    ownerLanguage: options.ownerLanguage,
    spokenLanguageCode: options.spokenLanguageCode,
  });

  const createToken = async () => {
    if (options.createTokenImpl) {
      return options.createTokenImpl({
        apiKey,
        systemInstruction,
        expireTime,
        newSessionExpireTime,
      });
    }
    const aiAlpha = new GoogleGenAI({
      apiKey,
      httpOptions: {
        apiVersion: GEMINI_LIVE_API_VERSION,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    return aiAlpha.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: GEMINI_LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
            },
            systemInstruction,
          },
        },
        httpOptions: { apiVersion: GEMINI_LIVE_API_VERSION },
      },
    });
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let tokenResult: { name?: string };
  try {
    tokenResult = await Promise.race([
      createToken(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new GeminiLiveUpstreamError(
                504,
                'Starting the live voice session timed out. Try again or use clip recording.',
                'UPSTREAM_TIMEOUT'
              )
            ),
          GEMINI_LIVE_TOKEN_TIMEOUT_MS
        );
      }),
    ]);
  } catch (err) {
    throw mapGeminiTokenError(err);
  } finally {
    if (timer) clearTimeout(timer);
  }

  const tokenName = typeof tokenResult?.name === 'string' ? tokenResult.name.trim() : '';
  if (!tokenName || !tokenName.startsWith('auth_tokens/')) {
    throw new GeminiLiveUpstreamError(
      502,
      'Live voice session token response was invalid. Use clip recording or Type instead.',
      'GEMINI_LIVE_INVALID_TOKEN'
    );
  }

  return {
    token: tokenName,
    model: GEMINI_LIVE_MODEL,
    wsUrl: GEMINI_LIVE_WS_BASE_URL,
    apiVersion: GEMINI_LIVE_API_VERSION,
    expiresAt: expireTime,
    newSessionExpiresAt: newSessionExpireTime,
  };
}
