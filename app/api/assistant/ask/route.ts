import { NextResponse } from 'next/server';
import {
  extractBearerToken,
  ServerAuthError,
  verifyFirebaseIdToken,
} from '@/lib/server-auth';
import {
  AssistantFirestoreError,
  fetchSingleTicketStrictViaRest,
} from '@/lib/assistant-firestore-server';
import {
  AssistantDependencyError,
  AssistantTicketNotFoundError,
  handleAssistantAsk,
  resolveProxySafeErrorStatus,
  validateAssistantAskPayload,
} from '@/lib/assistant-engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Vary: 'Authorization',
  'X-BTC-API-Route': 'assistant-ask',
};

export async function GET() {
  return NextResponse.json(
    {
      error: 'Use POST /api/assistant/ask with a verified shop Bearer token.',
      code: 'METHOD_NOT_ALLOWED',
    },
    { status: 405, headers: NO_STORE_HEADERS }
  );
}

// Lightweight per-shop-owner sliding-window rate limit (25 asks / 60s)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 25;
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

export async function POST(req: Request) {
  try {
    const idToken = extractBearerToken(req.headers.get('authorization'));
    if (!idToken) {
      return NextResponse.json(
        {
          error: 'Sign in with your Google shop account to use Ask Luna.',
          code: 'AUTH_REQUIRED',
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const session = await verifyFirebaseIdToken(idToken);

    if (isRateLimited(session.uid)) {
      return NextResponse.json(
        {
          error: 'Ask Luna is temporarily busy for this account. Please wait a few seconds and try again.',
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

    const validated = validateAssistantAskPayload(rawBody);
    if (!validated.ok) {
      return NextResponse.json(
        { error: validated.error, code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Intent-first: Firestore is ONLY queried when the classified intent actually
    // requires the single opened ticket (never for greetings, FAQs, or out-of-scope queries;
    // never fetches the whole shop queue).
    const result = await handleAssistantAsk(validated.payload, {
      timezone: validated.payload.shopTimezone || 'Asia/Kolkata',
      fetchSingleTicket: async (ticketId) => {
        const lookup = await fetchSingleTicketStrictViaRest(session.uid, ticketId, idToken);
        return lookup.kind === 'found' ? lookup.ticket : null;
      },
    });

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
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
    if (err instanceof AssistantTicketNotFoundError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
        },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof AssistantFirestoreError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          dependency: 'firestore',
          upstreamStatus: err.upstreamStatus ?? err.status,
          ...(err.upstreamReason ? { upstreamReason: err.upstreamReason } : {}),
        },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof AssistantDependencyError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          dependency: err.dependency,
          upstreamStatus: err.status,
        },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        error: 'Ask Luna could not check this ticket right now. Please try again.',
        code: 'ASSISTANT_ERROR',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
