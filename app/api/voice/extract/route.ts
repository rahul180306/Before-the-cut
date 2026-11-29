import { NextResponse } from 'next/server';
import { ServerAuthError, verifyRequestAuth } from '@/lib/server-auth';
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
} from '@/lib/voice-intake';
import type { SupportedLanguage } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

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
    await verifyRequestAuth(req);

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

    const rawSpokenCode =
      typeof body?.spokenLanguageCode === 'string' && body.spokenLanguageCode.trim()
        ? body.spokenLanguageCode.trim()
        : 'unknown';
    const spokenLanguageCode = isValidSttLanguageCode(rawSpokenCode)
      ? rawSpokenCode
      : 'unknown';

    const ownerLanguage: SupportedLanguage = isValidOwnerLanguage(body?.ownerLanguage)
      ? body.ownerLanguage
      : 'en';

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
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof VoiceExtractConfigError || err instanceof SarvamConfigError) {
      return NextResponse.json(
        { error: err.message, code: 'VOICE_NOT_CONFIGURED' },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof VoiceExtractUpstreamError || err instanceof SarvamUpstreamError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status, headers: NO_STORE_HEADERS }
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
