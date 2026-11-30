import { NextResponse } from 'next/server';
import {
  checkPerUidRateLimit,
  ServerAuthError,
  verifyRequestAuth,
} from '@/lib/server-auth';
import { resolveProxySafeErrorStatus } from '@/lib/assistant-engine';
import { SarvamConfigError, SarvamUpstreamError } from '@/lib/sarvam-server';
import {
  extractTicketDraftWithFallback,
  VoiceExtractConfigError,
  VoiceExtractUpstreamError,
} from '@/lib/voice-extract-server';
import {
  isValidOwnerLanguage,
  isValidSttLanguageCode,
  validateTranscriptInput,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';
import type { SupportedLanguage } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Vary: 'Authorization',
  'X-BTC-API-Route': 'voice-extract',
};

interface ExtractRequestBody {
  transcript?: unknown;
  spokenLanguageCode?: unknown;
  ownerLanguage?: unknown;
  timezone?: unknown;
  capturedAt?: unknown;
}

function normalizeTimezone(raw: unknown): string {
  if (typeof raw !== 'string') return 'Asia/Kolkata';
  const trimmed = raw.trim().slice(0, 64);
  if (!trimmed) return 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-IN', { timeZone: trimmed });
    return trimmed;
  } catch {
    return 'Asia/Kolkata';
  }
}

function normalizeCapturedAt(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

export async function POST(req: Request) {
  try {
    const session = await verifyRequestAuth(req);
    const rate = checkPerUidRateLimit({
      scope: 'voice-extract',
      uid: session.uid,
      maxRequests: 30,
      windowMs: 60_000,
    });
    if (rate.limited) {
      return NextResponse.json(
        {
          error: 'Voice ticket extraction is temporarily busy for this account. Please wait a moment and try again.',
          code: 'RATE_LIMITED',
        },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            'Retry-After': String(rate.retryAfterSeconds),
          },
        }
      );
    }

    let body: ExtractRequestBody;
    try {
      body = (await req.json()) as ExtractRequestBody;
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.', code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const validatedTranscript = validateTranscriptInput(body?.transcript);
    if (!validatedTranscript.ok) {
      return NextResponse.json(
        { error: validatedTranscript.error, code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    let spokenLanguageCode: SarvamSttLanguageCode = 'unknown';
    if (body?.spokenLanguageCode !== undefined && body?.spokenLanguageCode !== null) {
      if (typeof body.spokenLanguageCode !== 'string') {
        return NextResponse.json(
          { error: 'Selected spoken language is not supported.', code: 'INVALID_INPUT' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const trimmedSpoken = body.spokenLanguageCode.trim();
      if (trimmedSpoken) {
        if (!isValidSttLanguageCode(trimmedSpoken)) {
          return NextResponse.json(
            { error: 'Selected spoken language is not supported.', code: 'INVALID_INPUT' },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        spokenLanguageCode = trimmedSpoken;
      }
    }

    let ownerLanguage: SupportedLanguage = 'en';
    if (body?.ownerLanguage !== undefined && body?.ownerLanguage !== null) {
      if (typeof body.ownerLanguage !== 'string') {
        return NextResponse.json(
          { error: 'Unsupported owner language. Choose English (en) or Tamil (ta).', code: 'INVALID_INPUT' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const trimmedOwner = body.ownerLanguage.trim();
      if (trimmedOwner) {
        if (!isValidOwnerLanguage(trimmedOwner)) {
          return NextResponse.json(
            { error: 'Unsupported owner language. Choose English (en) or Tamil (ta).', code: 'INVALID_INPUT' },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        ownerLanguage = trimmedOwner;
      }
    }

    const timezone = normalizeTimezone(body?.timezone);
    const capturedAt = normalizeCapturedAt(body?.capturedAt);

    const extracted = await extractTicketDraftWithFallback({
      transcript: validatedTranscript.transcript,
      spokenLanguageCode,
      ownerLanguage,
      timezone,
      capturedAt,
    });

    return NextResponse.json(extracted, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ServerAuthError) {
      return NextResponse.json(
        { error: err.message, code: 'AUTH_REQUIRED' },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof VoiceExtractConfigError || err instanceof SarvamConfigError) {
      return NextResponse.json(
        { error: err.message, code: 'VOICE_NOT_CONFIGURED' },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof VoiceExtractUpstreamError || err instanceof SarvamUpstreamError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        error: 'Could not extract ticket details right now. Please complete the form manually.',
        code: 'EXTRACT_UPSTREAM_ERROR',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
