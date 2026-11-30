import { NextResponse } from 'next/server';
import { ServerAuthError, verifyRequestAuth } from '@/lib/server-auth';
import { resolveProxySafeErrorStatus } from '@/lib/assistant-engine';
import {
  GeminiLiveConfigError,
  GeminiLiveUpstreamError,
  issueGeminiLiveToken,
} from '@/lib/gemini-live-server';
import { isValidOwnerLanguage, isValidSttLanguageCode, type OwnerLanguageChoice } from '@/lib/voice-intake';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-BTC-API-Route': 'voice-live-token',
};

export async function POST(req: Request) {
  try {
    await verifyRequestAuth(req);

    let body: Record<string, unknown> = {};
    const rawContentType = req.headers.get('content-type') || '';
    if (rawContentType.toLowerCase().includes('application/json')) {
      try {
        const parsed = await req.json();
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        }
      } catch {
        return NextResponse.json(
          { error: 'Invalid JSON request body.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    const ownerLanguage: OwnerLanguageChoice = isValidOwnerLanguage(body['ownerLanguage'])
      ? body['ownerLanguage']
      : 'en';
    const rawSpoken = typeof body['spokenLanguageCode'] === 'string' ? body['spokenLanguageCode'].trim() : 'unknown';
    const spokenLanguageCode = isValidSttLanguageCode(rawSpoken) ? rawSpoken : 'unknown';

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
