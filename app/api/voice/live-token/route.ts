import { NextResponse } from 'next/server';
import {
  checkPerUidRateLimit,
  ServerAuthError,
  verifyRequestAuth,
} from '@/lib/server-auth';
import { resolveProxySafeErrorStatus } from '@/lib/assistant-engine';
import {
  GeminiLiveConfigError,
  GeminiLiveUpstreamError,
  issueGeminiLiveToken,
} from '@/lib/gemini-live-server';
import {
  isValidOwnerLanguage,
  isValidSttLanguageCode,
  type OwnerLanguageChoice,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Vary: 'Authorization',
  'X-BTC-API-Route': 'voice-live-token',
};

export async function POST(req: Request) {
  try {
    const session = await verifyRequestAuth(req);
    const rate = checkPerUidRateLimit({
      scope: 'voice-live-token',
      uid: session.uid,
      maxRequests: 10,
      windowMs: 60_000,
    });
    if (rate.limited) {
      return NextResponse.json(
        {
          error: 'Live voice session requests are temporarily rate-limited for this account. Please wait a moment.',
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

    let body: Record<string, unknown> = {};
    const rawContentType = req.headers.get('content-type') || '';
    if (rawContentType.toLowerCase().includes('application/json')) {
      try {
        const parsed = await req.json();
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        } else {
          return NextResponse.json(
            { error: 'Invalid JSON request body.', code: 'INVALID_INPUT' },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
      } catch {
        return NextResponse.json(
          { error: 'Invalid JSON request body.', code: 'INVALID_INPUT' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    let ownerLanguage: OwnerLanguageChoice = 'en';
    if (body['ownerLanguage'] !== undefined && body['ownerLanguage'] !== null) {
      if (typeof body['ownerLanguage'] !== 'string') {
        return NextResponse.json(
          { error: 'Unsupported owner language. Choose English (en) or Tamil (ta).', code: 'INVALID_INPUT' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const trimmedOwner = body['ownerLanguage'].trim();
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

    let spokenLanguageCode: SarvamSttLanguageCode = 'unknown';
    if (body['spokenLanguageCode'] !== undefined && body['spokenLanguageCode'] !== null) {
      if (typeof body['spokenLanguageCode'] !== 'string') {
        return NextResponse.json(
          { error: 'Selected spoken language is not supported.', code: 'INVALID_INPUT' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const trimmedSpoken = body['spokenLanguageCode'].trim();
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

    const issued = await issueGeminiLiveToken({
      ownerLanguage,
      spokenLanguageCode,
    });

    return NextResponse.json(issued, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ServerAuthError) {
      return NextResponse.json(
        { error: err.message, code: 'AUTH_REQUIRED' },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof GeminiLiveConfigError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof GeminiLiveUpstreamError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        error: 'Could not start a live voice session right now. Use clip recording or Type instead.',
        code: 'GEMINI_LIVE_UPSTREAM_ERROR',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
