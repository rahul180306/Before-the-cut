import { NextResponse } from 'next/server';
import { ServerAuthError, verifyRequestAuth } from '@/lib/server-auth';
import { resolveProxySafeErrorStatus } from '@/lib/assistant-engine';
import {
  GEMINI_TTS_MAX_CHARS,
  GEMINI_TTS_MODEL,
  GeminiAudioConfigError,
  GeminiAudioUpstreamError,
  synthesizeGeminiTts,
} from '@/lib/gemini-audio-server';
import { resolveAppLocale } from '@/lib/i18n/locales';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Vary: 'Authorization',
  'X-BTC-API-Route': 'assistant-tts',
};

// Per-shop-owner sliding-window rate limit (20 syntheses / 60s)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const requestLogByUid = new Map<string, number[]>();

function isRateLimited(uid: string, nowMs: number = Date.now()): boolean {
  const existing = requestLogByUid.get(uid) ?? [];
  const recent = existing.filter((ts) => nowMs - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    requestLogByUid.set(uid, recent);
    return true;
  }
  recent.push(nowMs);
  requestLogByUid.set(uid, recent);
  return false;
}

export async function GET() {
  return NextResponse.json(
    {
      error: 'Use POST /api/assistant/tts with a verified shop Bearer token.',
      code: 'METHOD_NOT_ALLOWED',
    },
    { status: 405, headers: NO_STORE_HEADERS }
  );
}

export async function POST(req: Request) {
  try {
    const session = await verifyRequestAuth(req);

    if (isRateLimited(session.uid)) {
      return NextResponse.json(
        {
          error: 'Audio playback is temporarily busy. Wait a few seconds and try again.',
          code: 'RATE_LIMITED',
        },
        { status: 429, headers: NO_STORE_HEADERS }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Expected a valid JSON request body.', code: 'INVALID_JSON' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: 'Request body must be a JSON object.', code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const obj = rawBody as Record<string, unknown>;
    const rawText = typeof obj['text'] === 'string' ? obj['text'].trim() : '';
    const locale = resolveAppLocale(obj['locale']);

    if (!rawText) {
      return NextResponse.json(
        { error: 'Text is required for audio playback.', code: 'EMPTY_TEXT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (rawText.length > GEMINI_TTS_MAX_CHARS) {
      return NextResponse.json(
        {
          error: `Audio playback is limited to ${GEMINI_TTS_MAX_CHARS} characters per reply.`,
          code: 'TEXT_TOO_LONG',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const result = await synthesizeGeminiTts({
      text: rawText,
      voiceName: 'Kore',
    });

    return new NextResponse(new Uint8Array(result.audioBuffer), {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': result.mimeType,
        'Content-Length': String(result.byteLength),
        'X-TTS-Model': GEMINI_TTS_MODEL,
        'X-TTS-Locale': locale,
      },
    });
  } catch (err) {
    if (err instanceof ServerAuthError) {
      return NextResponse.json(
        {
          error: err.message,
          code: 'AUTH_REQUIRED',
          upstreamStatus: err.status,
        },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof GeminiAudioConfigError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          upstreamStatus: err.status,
        },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof GeminiAudioUpstreamError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          upstreamStatus: err.status,
        },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        error: 'Could not generate spoken audio right now. Please try again.',
        code: 'TTS_ERROR',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
