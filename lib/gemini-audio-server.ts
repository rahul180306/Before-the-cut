import {
  AudioTranscriptionConfigMode,
  GoogleGenAI,
} from '@google/genai';
import {
  MAX_TRANSCRIPT_CHARS,
  type SarvamSttLanguageCode,
} from './voice-intake.ts';

export const GEMINI_TTS_MODEL = 'gemini-3.8-flash-tts';
export const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

export const GEMINI_TTS_MAX_CHARS = 500;
export const GEMINI_TTS_TIMEOUT_MS = 16_000;
export const GEMINI_TRANSCRIBE_TIMEOUT_MS = 14_000;

const TAILORING_CUSTOM_VOCABULARY = [
  'blouse',
  'saree',
  'zari',
  'kurta',
  'salwar',
  'churidar',
  'lehenga',
  'piping',
  'hem',
  'hemming',
  'dart',
  'pleats',
  'taper',
  'do not cut',
  'fold only',
  'half an inch',
  'quarter inch',
  'three quarters',
  'பிளவுஸ்',
  'புடவை',
  'அரை இன்ச்',
  'கால் இன்ச்',
  'வெட்ட வேண்டாம்',
];

export class GeminiAudioConfigError extends Error {
  readonly status = 503;
  readonly code = 'GEMINI_AUDIO_NOT_CONFIGURED';

  constructor(
    message = 'Gemini audio service is not configured on this server.'
  ) {
    super(message);
    this.name = 'GeminiAudioConfigError';
  }
}

export class GeminiAudioUpstreamError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code = 'GEMINI_AUDIO_UPSTREAM_ERROR') {
    super(message);
    this.name = 'GeminiAudioUpstreamError';
    this.status = status;
    this.code = code;
  }
}

function getGeminiApiKey(overrideKey?: string): string {
  const key = (overrideKey !== undefined ? overrideKey : process.env.GEMINI_API_KEY)?.trim() ?? '';
  if (!key) {
    throw new GeminiAudioConfigError();
  }
  return key;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function isTransientNetworkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return /fetch failed|econnreset|etimedout|socket hang up|enotfound|eai_again|networkerror/.test(msg);
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new GeminiAudioUpstreamError(504, timeoutMessage, 'UPSTREAM_TIMEOUT')),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runWithSingleTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isTransientNetworkError(err)) {
      await new Promise((r) => setTimeout(r, 500));
      return await fn();
    }
    throw err;
  }
}

function mapGeminiSdkError(err: unknown, contextLabel: string): GeminiAudioUpstreamError {
  if (err instanceof GeminiAudioUpstreamError) return err;
  const rec = (err && typeof err === 'object' ? (err as Record<string, unknown>) : {}) as Record<
    string,
    unknown
  >;
  const rawStatus = typeof rec['status'] === 'number' ? rec['status'] : undefined;
  const rawMsg = typeof rec['message'] === 'string' ? rec['message'].toLowerCase() : '';

  if (rawStatus === 401 || rawStatus === 403 || /api_key_invalid|permission_denied/.test(rawMsg)) {
    return new GeminiAudioUpstreamError(
      502,
      `${contextLabel} could not authenticate with the server Gemini API key.`,
      'GEMINI_AUTH_ERROR'
    );
  }
  if (rawStatus === 429 || /resource_exhausted|quota|rate limit/.test(rawMsg)) {
    return new GeminiAudioUpstreamError(
      429,
      `${contextLabel} is temporarily rate-limited. Wait a moment and try again.`,
      'RATE_LIMITED'
    );
  }
  if (rawStatus === 404 || /not_found|model.*not found/.test(rawMsg)) {
    return new GeminiAudioUpstreamError(
      502,
      `${contextLabel} model is currently unavailable on this API key.`,
      'GEMINI_MODEL_UNAVAILABLE'
    );
  }
  return new GeminiAudioUpstreamError(
    502,
    `${contextLabel} is temporarily unavailable. Please try again.`,
    'GEMINI_UPSTREAM_ERROR'
  );
}

export interface WavMetadata {
  isValidWav: boolean;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataLength: number;
  durationSec: number;
}

export function parseWavMetadata(buf: Buffer): WavMetadata {
  if (
    buf.length < 44 ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    return {
      isValidWav: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      dataOffset: 0,
      dataLength: buf.length,
      durationSec: 0,
    };
  }

  let offset = 12;
  let channels = buf.readUInt16LE(22);
  let sampleRate = buf.readUInt32LE(24);
  let bitsPerSample = buf.readUInt16LE(34);
  let dataOffset = 44;
  let dataLength = Math.max(0, buf.length - 44);

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ' && offset + 24 <= buf.length) {
      channels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataLength = Math.min(chunkSize, Math.max(0, buf.length - dataOffset));
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  const bytesPerSec = sampleRate * Math.max(1, channels) * (Math.max(8, bitsPerSample) / 8);
  const durationSec = bytesPerSec > 0 ? dataLength / bytesPerSec : 0;

  return {
    isValidWav: sampleRate > 0 && channels > 0 && bitsPerSample > 0 && dataLength > 0,
    sampleRate,
    channels,
    bitsPerSample,
    dataOffset,
    dataLength,
    durationSec,
  };
}

export function buildWavFromPcm16Mono(pcmBuffer: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  const dataSize = pcmBuffer.length;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

/**
 * Synthesizes spoken audio using Google's `gemini-3.8-flash-tts` model.
 * Unary output is a complete 24kHz mono 16-bit WAV file (`audio/wav`).
 */
export async function synthesizeGeminiTts(params: {
  text: string;
  voiceName?: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  timeoutMs?: number;
  apiKey?: string;
  generateContentImpl?: (args: unknown) => Promise<{
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    }>;
  }>;
}): Promise<{
  audioBuffer: Buffer;
  mimeType: 'audio/wav';
  byteLength: number;
  model: typeof GEMINI_TTS_MODEL;
}> {
  const cleanText = params.text.trim();
  if (!cleanText) {
    throw new GeminiAudioUpstreamError(400, 'Text is required for audio playback.', 'EMPTY_TEXT');
  }
  if (cleanText.length > GEMINI_TTS_MAX_CHARS) {
    throw new GeminiAudioUpstreamError(
      400,
      `Audio playback is limited to ${GEMINI_TTS_MAX_CHARS} characters at a time.`,
      'TEXT_TOO_LONG'
    );
  }

  const timeoutMs = Math.max(2_000, params.timeoutMs ?? GEMINI_TTS_TIMEOUT_MS);
  const voiceName = params.voiceName ?? 'Kore';

  const invoke = async () => {
    const requestPayload = {
      model: GEMINI_TTS_MODEL,
      contents: [{ role: 'user', parts: [{ text: cleanText }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    };

    if (params.generateContentImpl) {
      return params.generateContentImpl(requestPayload);
    }

    const apiKey = getGeminiApiKey(params.apiKey);
    const ai = createGeminiClient(apiKey);
    return ai.models.generateContent(requestPayload);
  };

  let response: Awaited<ReturnType<typeof invoke>>;
  try {
    response = await runWithSingleTransientRetry(() =>
      withTimeout(invoke(), timeoutMs, 'Speech playback timed out. Please try again.')
    );
  } catch (err) {
    if (err instanceof GeminiAudioConfigError) throw err;
    throw mapGeminiSdkError(err, 'Gemini speech playback');
  }

  const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inlineData?.data) {
    throw new GeminiAudioUpstreamError(
      502,
      'Speech model returned no audio data. Please try again.',
      'GEMINI_EMPTY_AUDIO'
    );
  }

  const rawBuf = Buffer.from(inlineData.data, 'base64');
  if (rawBuf.length < 44) {
    throw new GeminiAudioUpstreamError(
      502,
      'Speech model returned an incomplete audio clip.',
      'GEMINI_INVALID_AUDIO'
    );
  }

  // Unary gemini-3.8-flash-tts returns complete WAV (RIFF header). If raw L16 PCM ever arrives, wrap it cleanly.
  const meta = parseWavMetadata(rawBuf);
  const audioBuffer = meta.isValidWav ? rawBuf : buildWavFromPcm16Mono(rawBuf, 24000);

  return {
    audioBuffer,
    mimeType: 'audio/wav',
    byteLength: audioBuffer.length,
    model: GEMINI_TTS_MODEL,
  };
}

/**
 * Transcribes pre-recorded audio using Google's dedicated `gemini-3.5-transcribe` model
 * in VERBATIM mode with tailoring vocabulary hints to preserve fractions, measurements,
 * and non-cut negations.
 */
export async function transcribeAudioWithGemini(params: {
  audioBuffer: ArrayBuffer;
  mimeType: string;
  languageCode: SarvamSttLanguageCode;
  timeoutMs?: number;
  apiKey?: string;
  generateContentImpl?: (args: unknown) => Promise<{ text?: string }>;
}): Promise<{ transcript: string; detectedLanguageCode: string }> {
  const timeoutMs = Math.max(2_000, params.timeoutMs ?? GEMINI_TRANSCRIBE_TIMEOUT_MS);
  const base64Audio = Buffer.from(params.audioBuffer).toString('base64');
  const languageCodes = params.languageCode === 'unknown' ? undefined : [params.languageCode];

  const invoke = async () => {
    const requestPayload = {
      model: GEMINI_TRANSCRIBE_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType || 'audio/webm',
              data: base64Audio,
            },
          },
        ],
      },
      config: {
        audioTranscriptionConfig: {
          mode: AudioTranscriptionConfigMode.VERBATIM,
          ...(languageCodes ? { languageCodes } : {}),
          customVocabulary: TAILORING_CUSTOM_VOCABULARY,
        },
      },
    };

    if (params.generateContentImpl) {
      return params.generateContentImpl(requestPayload);
    }

    const apiKey = getGeminiApiKey(params.apiKey);
    const ai = createGeminiClient(apiKey);
    return ai.models.generateContent(requestPayload);
  };

  let response: { text?: string };
  try {
    response = await runWithSingleTransientRetry(() =>
      withTimeout(
        invoke(),
        timeoutMs,
        'Voice transcription took too long to respond. Please try again or type below.'
      )
    );
  } catch (err) {
    if (err instanceof GeminiAudioConfigError) throw err;
    throw mapGeminiSdkError(err, 'Gemini transcription');
  }

  const transcript =
    typeof response?.text === 'string'
      ? response.text.trim().slice(0, MAX_TRANSCRIPT_CHARS)
      : '';

  if (!transcript) {
    throw new GeminiAudioUpstreamError(
      422,
      'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
      'NO_SPEECH_DETECTED'
    );
  }

  const inferredCode =
    params.languageCode !== 'unknown'
      ? params.languageCode
      : /[\u0B80-\u0BFF]/.test(transcript)
        ? 'ta-IN'
        : 'en-IN';

  return {
    transcript,
    detectedLanguageCode: inferredCode,
  };
}
