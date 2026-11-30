import { NextResponse } from 'next/server';
import {
  checkPerUidRateLimit,
  ServerAuthError,
  verifyRequestAuth,
} from '@/lib/server-auth';
import { SarvamConfigError, SarvamUpstreamError } from '@/lib/sarvam-server';
import { resolveProxySafeErrorStatus } from '@/lib/assistant-engine';
import {
  isValidVoiceSttProviderChoice,
  transcribeAudioWithFallback,
  TranscriptionConfigError,
  TranscriptionUpstreamError,
  type VoiceSttProviderChoice,
} from '@/lib/voice-transcribe-server';
import {
  isValidSttLanguageCode,
  validateAudioUpload,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  Vary: 'Authorization',
  'X-BTC-API-Route': 'voice-transcribe',
};

export async function POST(req: Request) {
  try {
    const session = await verifyRequestAuth(req);
    const rate = checkPerUidRateLimit({
      scope: 'voice-transcribe',
      uid: session.uid,
      maxRequests: 25,
      windowMs: 60_000,
    });
    if (rate.limited) {
      return NextResponse.json(
        {
          error: 'Voice transcription is temporarily busy for this account. Please wait a moment and try again.',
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

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return NextResponse.json(
        { error: 'Expected multipart/form-data audio upload.', code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json(
        { error: 'Could not read the uploaded audio form data.', code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof Blob)) {
      return NextResponse.json(
        { error: 'No audio clip was provided. Please record again or type below.', code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawLang = formData.get('languageCode');
    let languageCode: SarvamSttLanguageCode = 'unknown';
    if (typeof rawLang === 'string' && rawLang.trim()) {
      if (!isValidSttLanguageCode(rawLang.trim())) {
        return NextResponse.json(
          { error: 'Selected spoken language is not supported.', code: 'INVALID_INPUT' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      languageCode = rawLang.trim() as SarvamSttLanguageCode;
    }

    const rawProvider = formData.get('provider');
    let preferredProvider: VoiceSttProviderChoice | undefined;
    if (typeof rawProvider === 'string' && rawProvider.trim()) {
      if (!isValidVoiceSttProviderChoice(rawProvider)) {
        return NextResponse.json(
          {
            error: 'Unsupported speech recognition provider. Choose auto, gemini, sarvam, or groq.',
            code: 'INVALID_STT_PROVIDER',
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      preferredProvider = rawProvider.trim().toLowerCase() as VoiceSttProviderChoice;
    }

    const validation = validateAudioUpload(fileEntry.size, fileEntry.type);
    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.error, code: 'INVALID_INPUT' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const originalFileName =
      'name' in fileEntry && typeof fileEntry.name === 'string'
        ? fileEntry.name
        : undefined;

    const audioBuffer = await fileEntry.arrayBuffer();
    const result = await transcribeAudioWithFallback({
      audioBuffer,
      mimeType: validation.normalizedMime,
      fileName: originalFileName,
      languageCode,
      ...(preferredProvider ? { preferredProvider } : {}),
    });

    return NextResponse.json(
      {
        transcript: result.transcript,
        detectedLanguageCode: result.detectedLanguageCode,
        provider: result.provider,
        capturedAt: new Date().toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof ServerAuthError) {
      return NextResponse.json(
        { error: err.message, code: 'AUTH_REQUIRED' },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof TranscriptionConfigError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof SarvamConfigError) {
      return NextResponse.json(
        { error: err.message, code: 'TRANSCRIPTION_NOT_CONFIGURED' },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof SarvamUpstreamError || err instanceof TranscriptionUpstreamError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: resolveProxySafeErrorStatus(err.status), headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        error: 'Voice transcription failed unexpectedly. You can still type or paste below.',
        code: 'TRANSCRIPTION_UPSTREAM_ERROR',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
