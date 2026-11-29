import { NextResponse } from 'next/server';
import { ServerAuthError, verifyRequestAuth } from '@/lib/server-auth';
import { SarvamConfigError, SarvamUpstreamError } from '@/lib/sarvam-server';
import {
  transcribeAudioWithFallback,
  TranscriptionConfigError,
  TranscriptionUpstreamError,
} from '@/lib/voice-transcribe-server';
import {
  isValidSttLanguageCode,
  validateAudioUpload,
  type SarvamSttLanguageCode,
} from '@/lib/voice-intake';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(req: Request) {
  try {
    await verifyRequestAuth(req);

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return NextResponse.json(
        { error: 'Expected multipart/form-data audio upload.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json(
        { error: 'Could not read the uploaded audio form data.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof Blob)) {
      return NextResponse.json(
        { error: 'No audio clip was provided. Please record again or type below.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawLang = formData.get('languageCode');
    let languageCode: SarvamSttLanguageCode = 'unknown';
    if (typeof rawLang === 'string' && rawLang.trim()) {
      if (!isValidSttLanguageCode(rawLang.trim())) {
        return NextResponse.json(
          { error: 'Selected spoken language is not supported.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      languageCode = rawLang.trim() as SarvamSttLanguageCode;
    }

    const validation = validateAudioUpload(fileEntry.size, fileEntry.type);
    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.error },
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
    });

    return NextResponse.json(
      {
        transcript: result.transcript,
        detectedLanguageCode: result.detectedLanguageCode,
        capturedAt: new Date().toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof ServerAuthError) {
      return NextResponse.json(
        { error: err.message, code: 'AUTH_REQUIRED' },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof SarvamConfigError || err instanceof TranscriptionConfigError) {
      return NextResponse.json(
        { error: err.message, code: 'TRANSCRIPTION_NOT_CONFIGURED' },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    if (err instanceof SarvamUpstreamError || err instanceof TranscriptionUpstreamError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status, headers: NO_STORE_HEADERS }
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
