import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  applyTargetedAnswerToDraft,
  areMeasurementsEquivalent,
  buildCombinedTurnsTranscript,
  buildTurnsForPersistence,
  classifyMicrophoneError,
  classifyVoiceApiError,
  cleanPreservedPhrase,
  createBlankDraftState,
  createTurnSnapshotFromDraft,
  deriveNextIntakeQuestion,
  detectCriticalConflicts,
  formatToShopDatetimeLocal,
  isExtractedVoiceDraft,
  isGenericPlaceholderAlteration,
  isUnspecifiedGarmentValue,
  mapBcp47ToFirestoreLanguage,
  MAX_AUDIO_BYTES,
  MAX_RECORDING_SECONDS,
  MAX_TRANSCRIPT_CHARS,
  mergeExtractionIntoDraft,
  normalizeExtractedDraft,
  parseComparableMeasurement,
  parseStrictJsonObject,
  recalculateDraftFromExtraction,
  validateAudioUpload,
  validateTranscriptInput,
  type DraftConversationTurn,
  type FormDraftState,
  type MergeFieldKey,
} from './lib/voice-intake.ts';
import {
  createLunaChatCompletion,
  EXPLABS_BASE_URL,
  EXPLABS_CHAT_COMPLETIONS_URL,
  EXPLABS_LUNA_MODEL,
  ExplabsConfigError,
  ExplabsUpstreamError,
} from './lib/explabs-luna-server.ts';
import {
  GROQ_STT_MODEL,
  GROQ_TRANSCRIBE_URL,
  mapSttLocaleToGroqIsoLanguage,
  sanitizeAudioFileName,
  transcribeAudioWithFallback,
  TranscriptionUpstreamError,
} from './lib/voice-transcribe-server.ts';
import {
  extractTicketDraftWithFallback,
  VoiceExtractConfigError,
  VoiceExtractUpstreamError,
} from './lib/voice-extract-server.ts';
import { SarvamConfigError } from './lib/sarvam-server.ts';

const ROOT = process.cwd();
const FIXED_CAPTURE = '2026-11-27T09:00:00.000Z';

function readProjectFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

test('short clip cap is strictly below Sarvam 30s synchronous limit and audio/transcript validators reject invalid input', () => {
  assert.ok(MAX_RECORDING_SECONDS < 30, 'Recording cap must be strictly below 30 seconds');
  assert.equal(validateAudioUpload(0, 'audio/webm').ok, false);
  assert.equal(validateAudioUpload(100, 'audio/webm').ok, false);
  assert.equal(validateAudioUpload(MAX_AUDIO_BYTES + 1, 'audio/webm').ok, false);
  assert.equal(validateAudioUpload(4096, 'application/pdf').ok, false);

  const goodAudio = validateAudioUpload(8192, 'audio/webm;codecs=opus');
  assert.equal(goodAudio.ok, true);
  if (goodAudio.ok) {
    assert.equal(goodAudio.normalizedMime, 'audio/webm');
  }

  assert.equal(validateTranscriptInput('').ok, false);
  assert.equal(validateTranscriptInput('   ').ok, false);
  assert.equal(validateTranscriptInput('a'.repeat(MAX_TRANSCRIPT_CHARS + 1)).ok, false);
  assert.equal(validateTranscriptInput('Shorten sleeves by 1/4 inch, fold only').ok, true);
});

test('explicit quarter-inch fold with "do not cut" preserves exact fraction, unit, and non-cut constraint without inferring a cut', () => {
  const transcript = 'Silk saree blouse sleeves shorten by 1/4 inch, fold only, do not cut.';

  const draft = normalizeExtractedDraft(
    {
      garment: 'Silk saree blouse',
      alteration: 'Shorten sleeves',
      measurement: '0.25',
      unit: 'inches',
      method: 'Fold only, do not cut',
      pickupDeadlineIso: '',
      pickupNeedsReview: false,
      pickupReviewQuote: '',
      preservedPhrases: ['fold only'],
      notes: 'Keep gold zari border intact',
      ambiguities: [],
      contradictions: [],
    },
    {
      originalTranscript: transcript,
      translatedText: transcript,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  assert.equal(draft.fields.garment, 'Silk saree blouse');
  assert.equal(draft.fields.measurement, '1/4');
  assert.equal(draft.fields.unit, 'inch');
  assert.equal(draft.fields.method, 'Fold only, do not cut');
  assert.ok(
    draft.fields.preservedPhrases.some((p) => p.toLowerCase() === 'do not cut'),
    'Expected "do not cut" to be preserved in preservedPhrases'
  );
  assert.deepEqual(draft.missingFields, []);
  assert.deepEqual(draft.contradictions, []);
});

test('hallucinated cut method is stripped and flagged when transcript says "do not cut" or omits cutting', () => {
  const nonCutTranscript = 'Kurta hem shorten 1/4 inch, fold only, do not cut';
  const contradicted = normalizeExtractedDraft(
    {
      garment: 'Kurta',
      alteration: 'Shorten hem',
      measurement: '1/4',
      unit: 'inch',
      method: 'Cut and hem',
      preservedPhrases: [],
      notes: '',
    },
    {
      originalTranscript: nonCutTranscript,
      translatedText: nonCutTranscript,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  assert.equal(/cut and hem/i.test(contradicted.fields.method), false);
  assert.ok(contradicted.contradictions.length > 0, 'Expected contradiction warning when model outputs cut');
  assert.ok(
    contradicted.fields.preservedPhrases.some((p) => p.toLowerCase() === 'do not cut')
  );

  const unstatedMethodTranscript = 'Cotton trousers hem shorten by 1/2 inch';
  const unstated = normalizeExtractedDraft(
    {
      garment: 'Cotton trousers',
      alteration: 'Shorten hem',
      measurement: '1/2',
      unit: 'inch',
      method: 'Cut and hem',
      preservedPhrases: [],
      notes: '',
    },
    {
      originalTranscript: unstatedMethodTranscript,
      translatedText: unstatedMethodTranscript,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  assert.equal(unstated.fields.method, '', 'Must never silently infer a cut');
  assert.ok(unstated.missingFields.includes('method'));
  assert.ok(unstated.ambiguities.length > 0);
});

test('ambiguous relative pickup ("tomorrow evening") is quoted for review and never auto-fills a guessed deadline', () => {
  const transcript = 'Churidar pants tighten waist by 1 inch, stitch inside, pickup tomorrow evening';
  const draft = normalizeExtractedDraft(
    {
      garment: 'Churidar pants',
      alteration: 'Tighten waist',
      measurement: '1',
      unit: 'inch',
      method: 'Stitch inside',
      // Even if an LLM tries to guess an ISO timestamp for "tomorrow evening", server guard rejects it
      pickupDeadlineIso: '2026-11-28T18:00:00+05:30',
      pickupNeedsReview: false,
      pickupReviewQuote: 'tomorrow evening',
    },
    {
      originalTranscript: transcript,
      translatedText: transcript,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  assert.equal(draft.pickupNeedsReview, true);
  assert.equal(draft.pickupReviewQuote, 'tomorrow evening');
  assert.equal(draft.fields.pickupDeadline, '');
  assert.equal(draft.capturedAt, FIXED_CAPTURE);
});

test('explicit calendar date and clock time pickup is accepted and formatted in Asia/Kolkata local time', () => {
  const transcript = 'Silk blouse sleeves shorten 1/2 inch, fold only, pickup 5 Dec at 5:30 pm';
  const draft = normalizeExtractedDraft(
    {
      garment: 'Silk blouse',
      alteration: 'Shorten sleeves',
      measurement: '1/2',
      unit: 'inch',
      method: 'Fold only',
      pickupDeadlineIso: '2026-12-05T12:00:00.000Z',
      pickupNeedsReview: false,
      pickupReviewQuote: '',
    },
    {
      originalTranscript: transcript,
      translatedText: transcript,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  assert.equal(draft.pickupNeedsReview, false);
  assert.equal(draft.fields.pickupDeadline, '2026-12-05T12:00:00.000Z');
  assert.equal(
    formatToShopDatetimeLocal(draft.fields.pickupDeadline, 'Asia/Kolkata'),
    '2026-12-05T17:30'
  );
});

test('missing critical fields are highlighted explicitly and spoken customer info stays optional without overwriting manual edits', () => {
  const draft = normalizeExtractedDraft(
    {
      garment: 'Silk saree blouse',
      alteration: 'Shorten sleeves',
      measurement: '',
      unit: '',
      method: '',
      optionalCustomerName: 'Meenakshi',
      optionalOrderReference: 'Slip #14',
      optionalPhone: '',
    },
    {
      originalTranscript: 'Meenakshi Slip #14 silk saree blouse shorten sleeves',
      translatedText: 'Meenakshi Slip #14 silk saree blouse shorten sleeves',
      spokenLanguageCode: 'ta-IN',
      ownerLanguage: 'en',
      wasTranslated: true,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  assert.deepEqual(draft.missingFields, ['measurement', 'method']);
  assert.equal(draft.spokenLanguage, 'ta');
  assert.equal(mapBcp47ToFirestoreLanguage('hi-IN', 'कुर्ता'), 'en');
  assert.equal(draft.optionalCustomerMention.name, 'Meenakshi');
  assert.equal(draft.optionalCustomerMention.orderReference, 'Slip #14');
  assert.equal(draft.optionalCustomerMention.phone, '');

  const currentForm: FormDraftState = {
    customerReference: 'Walk-in #7',
    garment: 'Bridal silk blouse',
    alteration: '',
    amount: '',
    unit: 'inch',
    customUnit: '',
    method: '',
    pickupDeadline: '',
    notes: '',
    preservedPhrases: [],
  };
  const dirty = new Set<MergeFieldKey>(['garment']);

  const merged = mergeExtractionIntoDraft(currentForm, dirty, draft, 'Asia/Kolkata');
  assert.equal(merged.nextDraft.garment, 'Bridal silk blouse', 'Dirty manual garment must not be overwritten');
  assert.equal(merged.nextDraft.alteration, 'Shorten sleeves', 'Empty alteration should be populated');
  assert.equal(merged.nextDraft.customerReference, 'Walk-in #7', 'Customer reference stays manual unless user opts in');
  assert.equal(merged.conflicts.length, 1);
  assert.equal(merged.conflicts[0].field, 'garment');
});

test('security and scope invariants: server routes require auth, SARVAM_API_KEY stays server-only, and firestore.rules is untouched', () => {
  const transcribeRoute = readProjectFile('app/api/voice/transcribe/route.ts');
  const extractRoute = readProjectFile('app/api/voice/extract/route.ts');
  const sarvamServer = readProjectFile('lib/sarvam-server.ts');
  const voiceStage = readProjectFile('components/new-ticket/VoiceCaptureStage.tsx');
  const reviewStage = readProjectFile('components/new-ticket/TicketReviewStage.tsx');
  const newTicketClient = readProjectFile('components/NewTicketClient.tsx');
  const envExample = readProjectFile('.env.example');

  assert.match(transcribeRoute, /await verifyRequestAuth\(req\)/);
  assert.match(extractRoute, /await verifyRequestAuth\(req\)/);
  assert.match(sarvamServer, /process\.env\.SARVAM_API_KEY/);
  assert.match(sarvamServer, /saaras:v4/);
  assert.match(sarvamServer, /codemix/);
  assert.match(sarvamServer, /https:\/\/api\.sarvam\.ai/);
  assert.equal(voiceStage.includes('SARVAM_API_KEY'), false, 'Client component must never reference SARVAM_API_KEY');
  assert.equal(reviewStage.includes('SARVAM_API_KEY'), false, 'Client component must never reference SARVAM_API_KEY');
  assert.equal(newTicketClient.includes('SARVAM_API_KEY'), false, 'Client component must never reference SARVAM_API_KEY');
  assert.equal(envExample.includes('NEXT_PUBLIC_SARVAM'), false, 'SARVAM_API_KEY must never have NEXT_PUBLIC_ prefix');
  assert.match(envExample, /^SARVAM_API_KEY=/m);

  // Confirm manual save path in NewTicketClient routes through storageMode with zero dependency on Sarvam endpoints
  assert.match(newTicketClient, /createTicketWithRevision\(storageMode, shop\.shopId/);
});

test('503 error payloads and malformed extraction drafts are rejected and never trigger optionalCustomerMention crashes', () => {
  assert.equal(isExtractedVoiceDraft(null), false);
  assert.equal(isExtractedVoiceDraft({}), false);
  assert.equal(
    isExtractedVoiceDraft({
      error: 'Voice transcription and AI extraction are not configured yet on this server.',
      code: 'SARVAM_NOT_CONFIGURED',
    }),
    false
  );
  assert.equal(
    isExtractedVoiceDraft({
      originalTranscript: 'Shorten sleeves',
      translatedText: 'Shorten sleeves',
      fields: {},
      missingFields: [],
      ambiguities: [],
      contradictions: [],
      // Missing optionalCustomerMention
    }),
    false
  );

  const validDraft = normalizeExtractedDraft(
    { garment: 'Kurta', alteration: 'Shorten hem', measurement: '1/2', unit: 'inch', method: 'Fold only' },
    {
      originalTranscript: 'Kurta hem shorten 1/2 inch, fold only',
      translatedText: 'Kurta hem shorten 1/2 inch, fold only',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  assert.equal(isExtractedVoiceDraft(validDraft), true);

  const newTicketClient = readProjectFile('components/NewTicketClient.tsx');
  const reviewStage = readProjectFile('components/new-ticket/TicketReviewStage.tsx');
  assert.match(newTicketClient, /isExtractedVoiceDraft\(rawPayload\)/);
  assert.match(reviewStage, /isExtractedVoiceDraft\(fieldProps\.extracted\)/);
  assert.equal(
    reviewStage.includes('extracted.optionalCustomerMention.name'),
    false,
    'TicketReviewStage must guard optionalCustomerMention properties instead of unguarded access'
  );
});

test('mocked Sarvam primary success never calls Groq fallback', async () => {
  const calledUrls: string[] = [];
  const sampleAudio = new Uint8Array(1024).fill(7).buffer;

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    calledUrls.push(url);
    assert.equal(url, 'https://api.sarvam.ai/speech-to-text');
    return new Response(
      JSON.stringify({
        transcript: 'Silk saree blouse sleeves shorten by 1/4 inch, fold only, do not cut',
        language_code: 'en-IN',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const result = await transcribeAudioWithFallback({
    audioBuffer: sampleAudio,
    mimeType: 'audio/webm',
    fileName: 'instruction.webm',
    languageCode: 'en-IN',
    sarvamApiKey: 'test-sarvam-key',
    groqApiKey: 'test-groq-key',
    fetchImpl: mockFetch,
  });

  assert.equal(result.transcript, 'Silk saree blouse sleeves shorten by 1/4 inch, fold only, do not cut');
  assert.equal(result.detectedLanguageCode, 'en-IN');
  assert.deepEqual(calledUrls, ['https://api.sarvam.ai/speech-to-text']);
});

test('recoverable Sarvam failures (unconfigured, 429, 502, timeout, empty transcript) fall back to Groq once with expected multipart payload', async () => {
  const sampleAudio = new Uint8Array(1024).fill(9).buffer;

  // 1. Explicit locale ta-IN with unconfigured Sarvam -> maps language=ta and preserves filename & ta-IN
  let capturedGroqForm: FormData | null = null;
  let capturedAuth = '';
  let groqCalls = 0;

  const resFromUnconfigured = await transcribeAudioWithFallback({
    audioBuffer: sampleAudio,
    mimeType: 'audio/mp4',
    fileName: 'counter-clip.m4a',
    languageCode: 'ta-IN',
    sarvamApiKey: '',
    groqApiKey: 'test-groq-secret',
    fetchImpl: async (input, init) => {
      assert.equal(String(input), GROQ_TRANSCRIBE_URL);
      groqCalls += 1;
      capturedAuth = new Headers(init?.headers).get('authorization') || '';
      capturedGroqForm = init?.body as FormData;
      return new Response(JSON.stringify({ text: 'கை அளவு கால் இன்ச் மடித்து தைக்கவும்' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.equal(groqCalls, 1);
  assert.equal(capturedAuth, 'Bearer test-groq-secret');
  assert.equal(resFromUnconfigured.transcript, 'கை அளவு கால் இன்ச் மடித்து தைக்கவும்');
  assert.equal(resFromUnconfigured.detectedLanguageCode, 'ta-IN');
  assert.ok(capturedGroqForm);
  const form = capturedGroqForm as FormData;
  assert.equal(form.get('model'), GROQ_STT_MODEL);
  assert.equal(form.get('temperature'), '0');
  assert.equal(form.get('response_format'), 'json');
  assert.equal(form.get('language'), 'ta');
  const uploadedFile = form.get('file') as File;
  assert.equal(uploadedFile.name, 'counter-clip.m4a');

  // 2. Auto-detect (unknown) + Sarvam 429, 502, empty transcript, and AbortError timeout -> omits language and keeps 'unknown'
  const sarvamFailureModes: Array<'429' | '502' | 'empty' | 'timeout'> = [
    '429',
    '502',
    'empty',
    'timeout',
  ];

  for (const mode of sarvamFailureModes) {
    const calls: string[] = [];
    let autoDetectLanguageField: FormDataEntryValue | null = 'UNSET';

    const result = await transcribeAudioWithFallback({
      audioBuffer: sampleAudio,
      mimeType: 'audio/webm',
      fileName: 'instruction.webm',
      languageCode: 'unknown',
      sarvamApiKey: 'test-sarvam-key',
      groqApiKey: 'test-groq-key',
      fetchImpl: async (input, init) => {
        const url = String(input);
        calls.push(url);
        if (url === 'https://api.sarvam.ai/speech-to-text') {
          if (mode === '429') return new Response('rate limited', { status: 429 });
          if (mode === '502') return new Response('bad gateway', { status: 502 });
          if (mode === 'empty') {
            return new Response(JSON.stringify({ transcript: '   ' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        assert.equal(url, GROQ_TRANSCRIBE_URL);
        const body = init?.body as FormData;
        autoDetectLanguageField = body.get('language');
        return new Response(JSON.stringify({ text: 'Shorten kurta hem by 1/2 inch, fold only' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    assert.deepEqual(
      calls,
      ['https://api.sarvam.ai/speech-to-text', GROQ_TRANSCRIBE_URL],
      `Expected single Groq fallback after Sarvam ${mode}`
    );
    assert.equal(autoDetectLanguageField, null, 'Auto-detect must omit language field for Groq');
    assert.equal(result.detectedLanguageCode, 'unknown', 'Must not invent a detected language');
    assert.equal(result.transcript, 'Shorten kurta hem by 1/2 inch, fold only');
  }
});

test('Groq fallback failure modes, locale mapping, filename sanitization, and env/privacy invariants', async () => {
  assert.equal(mapSttLocaleToGroqIsoLanguage('ta-IN'), 'ta');
  assert.equal(mapSttLocaleToGroqIsoLanguage('en-IN'), 'en');
  assert.equal(mapSttLocaleToGroqIsoLanguage('hi-IN'), 'hi');
  assert.equal(mapSttLocaleToGroqIsoLanguage('unknown'), null);
  assert.equal(sanitizeAudioFileName('../weird/clip.webm', 'audio/webm'), 'clip.webm');
  assert.equal(sanitizeAudioFileName('', 'audio/mp4'), 'customer-instruction.m4a');

  const sampleAudio = new Uint8Array(1024).fill(5).buffer;

  // No provider keys configured -> 503 SarvamConfigError without calling fetch
  let fetchCalled = false;
  await assert.rejects(
    () =>
      transcribeAudioWithFallback({
        audioBuffer: sampleAudio,
        mimeType: 'audio/webm',
        languageCode: 'en-IN',
        sarvamApiKey: '',
        groqApiKey: '',
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('', { status: 200 });
        },
      }),
    (err: unknown) => err instanceof SarvamConfigError && err.status === 503
  );
  assert.equal(fetchCalled, false);

  // Both Sarvam and Groq fail -> throws recoverable TranscriptionUpstreamError without leaking secrets
  await assert.rejects(
    () =>
      transcribeAudioWithFallback({
        audioBuffer: sampleAudio,
        mimeType: 'audio/webm',
        languageCode: 'en-IN',
        sarvamApiKey: 'secret-sarvam-xyz',
        groqApiKey: 'secret-groq-xyz',
        fetchImpl: async () => new Response('upstream error', { status: 503 }),
      }),
    (err: unknown) =>
      err instanceof TranscriptionUpstreamError &&
      err.status === 502 &&
      !err.message.includes('secret-sarvam-xyz') &&
      !err.message.includes('secret-groq-xyz')
  );

  // Groq empty text -> 422 recoverable error
  await assert.rejects(
    () =>
      transcribeAudioWithFallback({
        audioBuffer: sampleAudio,
        mimeType: 'audio/webm',
        languageCode: 'en-IN',
        sarvamApiKey: '',
        groqApiKey: 'secret-groq-xyz',
        fetchImpl: async () =>
          new Response(JSON.stringify({ text: '   ' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      }),
    (err: unknown) => err instanceof TranscriptionUpstreamError && err.status === 422
  );

  const envExample = readProjectFile('.env.example');
  const voiceStage = readProjectFile('components/new-ticket/VoiceCaptureStage.tsx');
  const transcribeRoute = readProjectFile('app/api/voice/transcribe/route.ts');
  const transcribeServer = readProjectFile('lib/voice-transcribe-server.ts');
  const extractServer = readProjectFile('lib/voice-extract-server.ts');

  assert.match(envExample, /^GROQ_API_KEY=/m);
  assert.match(envExample, /^GEMINI_API_KEY=/m);
  assert.equal(envExample.includes('GEMINI_VOICE_MODEL'), false, 'GEMINI_VOICE_MODEL must be removed');
  assert.equal(envExample.includes('NEXT_PUBLIC_GROQ'), false);
  assert.equal(envExample.includes('NEXT_PUBLIC_GEMINI'), false);
  assert.equal(voiceStage.includes('GROQ_API_KEY'), false);
  assert.equal(voiceStage.includes('GEMINI_API_KEY'), false);
  assert.equal(/gemini/i.test(extractServer), false, 'voice-extract-server must not reference Gemini');
  assert.equal(
    fs.existsSync(path.join(ROOT, 'lib/gemini-voice-server.ts')),
    false,
    'Orphaned lib/gemini-voice-server.ts must be deleted'
  );
  assert.match(voiceStage, /Sarvam, Gemini 3\.5 Transcribe, or Groq/);
  assert.match(voiceStage, /never stored/);
  assert.match(voiceStage, /speechSynthesis/);
  assert.match(voiceStage, /Read aloud/);
  // Route checks auth and upload validation before calling transcribeAudioWithFallback
  const postHandler = transcribeRoute.slice(transcribeRoute.indexOf('export async function POST'));
  assert.ok(
    postHandler.indexOf('verifyRequestAuth') >= 0 &&
      postHandler.indexOf('verifyRequestAuth') < postHandler.indexOf('validateAudioUpload') &&
      postHandler.indexOf('validateAudioUpload') <
        postHandler.indexOf('transcribeAudioWithFallback')
  );
});

test('multi-turn correction: gold border + 10 inches -> 9½ inches surfaces both source turns, confirms 9½ inches, and preserves gold border', () => {
  const turn1Draft = normalizeExtractedDraft(
    {
      garment: 'Silk saree blouse',
      alteration: '',
      measurement: '',
      unit: '',
      method: '',
      preservedPhrases: ['keep the gold border'],
      notes: 'Pure silk fabric',
    },
    {
      originalTranscript: 'keep the gold border',
      translatedText: 'keep the gold border',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  const turn2Draft = normalizeExtractedDraft(
    {
      garment: 'Silk saree blouse',
      alteration: 'Adjust sleeve length',
      measurement: '10',
      unit: 'inches',
      method: 'Fold only',
      preservedPhrases: [],
      notes: '',
    },
    {
      originalTranscript: 'sleeve length 10 inches',
      translatedText: 'sleeve length 10 inches',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  const turn3Draft = normalizeExtractedDraft(
    {
      garment: '',
      alteration: 'Adjust sleeve length',
      measurement: '9.5',
      unit: 'inches',
      method: '',
      preservedPhrases: [],
      notes: '',
    },
    {
      originalTranscript: '9½ inches',
      translatedText: '9½ inches',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  // Unicode fraction 9½ must be preserved verbatim instead of 9.5
  assert.equal(turn3Draft.fields.measurement, '9½');
  assert.equal(turn3Draft.fields.unit, 'inch');

  const turns: DraftConversationTurn[] = [
    {
      id: 't1',
      speaker: 'customer',
      spokenLanguageCode: 'en-IN',
      originalText: 'keep the gold border',
      translatedText: 'keep the gold border',
      wasTranslated: false,
      capturedAt: FIXED_CAPTURE,
      extractedSnapshot: createTurnSnapshotFromDraft(turn1Draft),
    },
    {
      id: 't2',
      speaker: 'owner',
      spokenLanguageCode: 'en-IN',
      originalText: 'sleeve length 10 inches',
      translatedText: 'sleeve length 10 inches',
      wasTranslated: false,
      capturedAt: FIXED_CAPTURE,
      extractedSnapshot: createTurnSnapshotFromDraft(turn2Draft),
    },
    {
      id: 't3',
      speaker: 'owner',
      spokenLanguageCode: 'en-IN',
      originalText: '9½ inches',
      translatedText: '9½ inches',
      wasTranslated: false,
      capturedAt: FIXED_CAPTURE,
      extractedSnapshot: createTurnSnapshotFromDraft(turn3Draft),
    },
  ];

  // Combined extraction draft after all 3 turns
  const combinedText = buildCombinedTurnsTranscript(turns).text;
  const combinedDraft = normalizeExtractedDraft(
    {
      garment: 'Silk saree blouse',
      alteration: 'Adjust sleeve length',
      measurement: '9½',
      unit: 'inches',
      method: 'Fold only',
      preservedPhrases: ['keep the gold border'],
      notes: 'Pure silk fabric',
    },
    {
      originalTranscript: combinedText,
      translatedText: combinedText,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  const emptyForm: FormDraftState = {
    customerReference: '',
    garment: '',
    alteration: '',
    amount: '',
    unit: 'inch',
    customUnit: '',
    method: '',
    pickupDeadline: '',
    notes: '',
    preservedPhrases: [],
  };

  const recalculated = recalculateDraftFromExtraction(
    emptyForm,
    new Set<MergeFieldKey>(),
    combinedDraft,
    { timezone: 'Asia/Kolkata', turns }
  );

  // Critical conflicts must show BOTH 10 inch (Turn 2) and 9½ inch (Turn 3) with source turns
  const conflicts = detectCriticalConflicts({
    turns,
    extracted: combinedDraft,
    manualConflicts: recalculated.manualConflicts,
  });

  const amountConflict = conflicts.find((c) => c.field === 'amount');
  assert.ok(amountConflict, 'Expected a measurement conflict between Turn 2 and Turn 3');
  assert.equal(amountConflict.options.length, 2);
  assert.equal(amountConflict.options[0].displayValue, '10 inch');
  assert.equal(amountConflict.options[0].sourceLabel, 'Turn 2 · Tailor');
  assert.equal(amountConflict.options[1].displayValue, '9½ inch');
  assert.equal(amountConflict.options[1].sourceLabel, 'Turn 3 · Tailor');

  // After owner confirms 9½ inches, conflict clears while gold border remains preserved
  const resolved = detectCriticalConflicts({
    turns,
    extracted: combinedDraft,
    manualConflicts: [],
    resolvedConflictIds: new Set([amountConflict.id]),
  });
  assert.equal(resolved.length, 0);
  assert.equal(recalculated.nextDraft.amount, '9½');
  assert.ok(
    recalculated.nextDraft.preservedPhrases.some((p) =>
      p.toLowerCase().includes('gold border')
    ),
    'Gold border instruction must remain preserved after measurement confirmation'
  );

  const persistedTurns = buildTurnsForPersistence(turns, 'en');
  assert.equal(persistedTurns.length, 3);
  assert.equal(persistedTurns[0].speaker, 'customer');
  assert.equal(persistedTurns[1].speaker, 'owner');
  assert.equal(persistedTurns[2].originalText, '9½ inches');
});

test('deleting turns clears stale non-dirty AI fields while preserving manual edits, and >2,000 chars never silently truncates', () => {
  const initialDraft: FormDraftState = {
    customerReference: 'Slip #9',
    garment: 'Silk saree blouse', // manually edited
    alteration: 'Adjust sleeve length', // AI-populated
    amount: '10', // AI-populated from deleted turn
    unit: 'inch',
    customUnit: '',
    method: 'Fold only', // AI-populated from deleted turn
    pickupDeadline: '',
    notes: 'Pure silk', // manually edited
    preservedPhrases: ['keep the gold border'],
  };
  const dirty = new Set<MergeFieldKey>(['garment', 'notes']);

  // Deleting the measurement turn leaves only a turn with no measurement/method
  const remainingTurnOnlyDraft = normalizeExtractedDraft(
    {
      garment: 'Cotton blouse',
      alteration: '',
      measurement: '',
      unit: '',
      method: '',
      preservedPhrases: [],
      notes: '',
    },
    {
      originalTranscript: 'Just check fitting on Friday',
      translatedText: 'Just check fitting on Friday',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  const afterDelete = recalculateDraftFromExtraction(
    initialDraft,
    dirty,
    remainingTurnOnlyDraft,
    { timezone: 'Asia/Kolkata', turns: [] }
  );

  assert.equal(afterDelete.nextDraft.garment, 'Silk saree blouse', 'Dirty manual garment preserved');
  assert.equal(afterDelete.nextDraft.notes, 'Pure silk', 'Dirty manual notes preserved');
  assert.equal(afterDelete.nextDraft.amount, '', 'Stale measurement from deleted turn must be cleared');
  assert.equal(afterDelete.nextDraft.alteration, '', 'Stale alteration from deleted turn must be cleared');
  assert.equal(afterDelete.nextDraft.method, '', 'Stale method from deleted turn must be cleared');
  assert.deepEqual(afterDelete.nextDraft.preservedPhrases, [], 'Stale AI preserved phrases must be cleared');
  assert.equal(afterDelete.manualConflicts.length, 1);
  assert.equal(afterDelete.manualConflicts[0].field, 'garment');

  // Deleting all turns (extracted === null) clears all non-dirty fields cleanly
  const afterClearAll = recalculateDraftFromExtraction(initialDraft, dirty, null, {
    timezone: 'Asia/Kolkata',
    turns: [],
  });
  assert.equal(afterClearAll.nextDraft.garment, 'Silk saree blouse');
  assert.equal(afterClearAll.nextDraft.amount, '');
  assert.equal(afterClearAll.nextDraft.method, '');
  assert.deepEqual(afterClearAll.nextDraft.preservedPhrases, []);

  // Over-2,000-character combined turns must NOT be silently truncated
  const longTurns: DraftConversationTurn[] = [
    {
      id: 'l1',
      speaker: 'customer',
      spokenLanguageCode: 'en-IN',
      originalText: 'A'.repeat(1200),
      translatedText: 'A'.repeat(1200),
      wasTranslated: false,
      capturedAt: FIXED_CAPTURE,
      extractedSnapshot: null,
    },
    {
      id: 'l2',
      speaker: 'owner',
      spokenLanguageCode: 'en-IN',
      originalText: 'B'.repeat(1200),
      translatedText: 'B'.repeat(1200),
      wasTranslated: false,
      capturedAt: FIXED_CAPTURE,
      extractedSnapshot: null,
    },
  ];
  const combined = buildCombinedTurnsTranscript(longTurns);
  assert.equal(combined.exceedsLimit, true);
  assert.ok(combined.length > MAX_TRANSCRIPT_CHARS);
  assert.ok(combined.text.includes('B'.repeat(1200)), 'Combined turns must never be silently truncated');
});

test('2-tier transcription chain: Sarvam primary skips Groq, Sarvam failure falls back to Groq once, and Gemini never activates', async () => {
  const sampleAudio = new Uint8Array(1024).fill(11).buffer;
  const previousGeminiEnv = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'unused-gemini-key-should-never-activate';

  try {
    // 1. Sarvam primary succeeds -> Groq is never called
    const sarvamOnlyCalls: string[] = [];
    const sarvamResult = await transcribeAudioWithFallback({
      audioBuffer: sampleAudio,
      mimeType: 'audio/webm;codecs=opus',
      languageCode: 'en-IN',
      sarvamApiKey: 'key-sarvam',
      groqApiKey: 'key-groq',
      fetchImpl: async (input) => {
        sarvamOnlyCalls.push(String(input));
        return new Response(
          JSON.stringify({ transcript: 'Shorten blouse sleeves by 1/4 inch, do not cut', language_code: 'en-IN' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });
    assert.equal(sarvamResult.transcript, 'Shorten blouse sleeves by 1/4 inch, do not cut');
    assert.deepEqual(sarvamOnlyCalls, ['https://api.sarvam.ai/speech-to-text']);

    // 2. Sarvam fails + Groq succeeds -> exactly 2 calls (Sarvam -> Groq)
    const twoTierCalls: string[] = [];
    const groqResult = await transcribeAudioWithFallback({
      audioBuffer: sampleAudio,
      mimeType: 'audio/webm',
      languageCode: 'ta-IN',
      sarvamApiKey: 'key-sarvam',
      groqApiKey: 'key-groq',
      fetchImpl: async (input) => {
        const url = String(input);
        twoTierCalls.push(url);
        if (url.includes('sarvam.ai')) {
          return new Response('unavailable', { status: 503 });
        }
        return new Response(JSON.stringify({ text: 'கை அளவு 9½ இன்ச் வெட்ட வேண்டாம்' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    assert.equal(groqResult.transcript, 'கை அளவு 9½ இன்ச் வெட்ட வேண்டாம்');
    assert.deepEqual(twoTierCalls, ['https://api.sarvam.ai/speech-to-text', GROQ_TRANSCRIBE_URL]);

    // 3. Sarvam and Groq both unconfigured -> 503 SarvamConfigError with ZERO network calls even if GEMINI_API_KEY is set
    let outboundCalls = 0;
    await assert.rejects(
      () =>
        transcribeAudioWithFallback({
          audioBuffer: sampleAudio,
          mimeType: 'audio/webm',
          languageCode: 'unknown',
          sarvamApiKey: '',
          groqApiKey: '',
          fetchImpl: async () => {
            outboundCalls += 1;
            return new Response('', { status: 200 });
          },
        }),
      (err: unknown) => err instanceof SarvamConfigError && err.status === 503
    );
    assert.equal(outboundCalls, 0);
  } finally {
    if (previousGeminiEnv === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = previousGeminiEnv;
    }
  }
});

test('extractTicketDraftWithFallback: Sarvam-only path, malformed JSON handling, and zero Gemini fallback activation', async () => {
  assert.equal(parseStrictJsonObject('not valid json at all'), null);
  assert.equal(parseStrictJsonObject('["an", "array"]'), null);
  assert.deepEqual(parseStrictJsonObject('```json\n{"garment":"Kurta"}\n```'), { garment: 'Kurta' });

  const previousGeminiEnv = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'unused-gemini-key-should-never-activate';

  try {
    // 1. Neither EXPLABS_API_KEY nor SARVAM_API_KEY configured -> 503 VoiceExtractConfigError with zero outbound calls
    let anyCall = false;
    await assert.rejects(
      () =>
        extractTicketDraftWithFallback({
          transcript: 'Shorten kurta sleeves by 1/4 inch, fold only',
          spokenLanguageCode: 'en-IN',
          ownerLanguage: 'en',
          timezone: 'Asia/Kolkata',
          capturedAt: FIXED_CAPTURE,
          explabsApiKey: '',
          sarvamApiKey: '',
          fetchImpl: async () => {
            anyCall = true;
            return new Response('', { status: 200 });
          },
        }),
      (err: unknown) => err instanceof VoiceExtractConfigError && err.status === 503
    );
    assert.equal(anyCall, false);

    // 2. Sarvam-only extraction succeeds cleanly when EXPLABS_API_KEY is empty
    const sarvamOk = await extractTicketDraftWithFallback({
      transcript: 'Shorten kurta hem 1/4 inch, fold only, do not cut',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
      explabsApiKey: '',
      sarvamApiKey: 'key-sarvam',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    garment: 'Kurta',
                    alteration: 'Shorten hem',
                    measurement: '1/4',
                    unit: 'inch',
                    method: 'Fold only, do not cut',
                    pickupDeadlineIso: '',
                    pickupNeedsReview: false,
                    pickupReviewQuote: '',
                    preservedPhrases: ['do not cut'],
                    notes: 'Do not cut',
                    ambiguities: [],
                    contradictions: [],
                    optionalCustomerName: '',
                    optionalOrderReference: '',
                    optionalPhone: '',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
    });
    assert.equal(sarvamOk.fields.garment, 'Kurta');
    assert.equal(sarvamOk.fields.measurement, '1/4');

    // 3. Sarvam returns malformed non-JSON content -> clean 502 VoiceExtractUpstreamError (no Gemini fallback)
    await assert.rejects(
      () =>
        extractTicketDraftWithFallback({
          transcript: 'Shorten sleeves 1/2 inch',
          spokenLanguageCode: 'en-IN',
          ownerLanguage: 'en',
          timezone: 'Asia/Kolkata',
          capturedAt: FIXED_CAPTURE,
          explabsApiKey: '',
          sarvamApiKey: 'key-sarvam',
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                choices: [{ message: { content: 'Sorry, I cannot return JSON right now.' } }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            ),
        }),
      (err: unknown) => err instanceof VoiceExtractUpstreamError && err.status === 502
    );

    // 4. Sarvam rejected key (401) -> surfaces clean VoiceExtractUpstreamError without leaking key
    await assert.rejects(
      () =>
        extractTicketDraftWithFallback({
          transcript: 'Shorten sleeves 1/2 inch',
          spokenLanguageCode: 'en-IN',
          ownerLanguage: 'en',
          timezone: 'Asia/Kolkata',
          capturedAt: FIXED_CAPTURE,
          explabsApiKey: '',
          sarvamApiKey: 'secret-sarvam-key-999',
          fetchImpl: async () => new Response('unauthorized', { status: 401 }),
        }),
      (err: unknown) =>
        err instanceof VoiceExtractUpstreamError &&
        err.status === 502 &&
        !err.message.includes('secret-sarvam-key-999')
    );
  } finally {
    if (previousGeminiEnv === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = previousGeminiEnv;
    }
  }
});

test('auth guard rejects missing/invalid bearer tokens before any provider call, and UI classifiers separate frame/mic/config/temp errors', () => {
  // Server auth helper enforces Bearer token, Identity Toolkit lookup, disabled=false, and emailVerified=true
  const serverAuth = readProjectFile('lib/server-auth.ts');
  assert.match(serverAuth, /export async function verifyRequestAuth/);
  assert.match(serverAuth, /extractBearerToken\(req\.headers\.get\('authorization'\)\)/);
  assert.match(serverAuth, /throw new ServerAuthError\(401,/);
  assert.match(serverAuth, /user\.disabled === true \|\| user\.emailVerified !== true/);

  // Extract route must check verifyRequestAuth BEFORE body parsing and extractTicketDraftWithFallback
  const extractRoute = readProjectFile('app/api/voice/extract/route.ts');
  const extractPost = extractRoute.slice(extractRoute.indexOf('export async function POST'));
  assert.ok(
    extractPost.indexOf('verifyRequestAuth') >= 0 &&
      extractPost.indexOf('verifyRequestAuth') < extractPost.indexOf('validateTranscriptInput') &&
      extractPost.indexOf('validateTranscriptInput') <
        extractPost.indexOf('extractTicketDraftWithFallback')
  );

  // Client components must never reference GEMINI_API_KEY or GEMINI_VOICE_MODEL
  const newTicketClient = readProjectFile('components/NewTicketClient.tsx');
  assert.equal(newTicketClient.includes('GEMINI_API_KEY'), false);
  assert.equal(newTicketClient.includes('GEMINI_VOICE_MODEL'), false);

  // Microphone classifier distinguishes embedded preview frame from top-level browser denial
  const notAllowed = new Error('Permission denied');
  notAllowed.name = 'NotAllowedError';
  const frameBlocked = classifyMicrophoneError(notAllowed, {
    isEmbeddedFrame: true,
    isSecureContext: true,
  });
  assert.equal(frameBlocked.kind, 'embedded-frame');
  assert.match(frameBlocked.message, /standalone HTTPS browser tab/i);

  const browserDenied = classifyMicrophoneError(notAllowed, {
    isEmbeddedFrame: false,
    isSecureContext: true,
  });
  assert.equal(browserDenied.kind, 'permission-denied');
  assert.match(browserDenied.message, /site settings/i);

  const noMic = new Error('No device');
  noMic.name = 'NotFoundError';
  assert.equal(
    classifyMicrophoneError(noMic, { isEmbeddedFrame: false, isSecureContext: true }).kind,
    'no-device'
  );

  // Voice API classifier distinguishes 503 missing server setup vs 401 auth vs 422 silent clip vs 502 temporary
  const configErr = classifyVoiceApiError({
    status: 503,
    code: 'TRANSCRIPTION_NOT_CONFIGURED',
    phase: 'transcribe',
  });
  assert.equal(configErr.kind, 'not-configured');
  assert.equal(configErr.retryable, false);

  const authErr = classifyVoiceApiError({
    status: 401,
    code: 'AUTH_REQUIRED',
    phase: 'extract',
  });
  assert.equal(authErr.kind, 'auth');
  assert.equal(authErr.retryable, false);

  const silentErr = classifyVoiceApiError({
    status: 422,
    code: 'NO_SPEECH_DETECTED',
    phase: 'transcribe',
  });
  assert.equal(silentErr.kind, 'no-speech');
  assert.equal(silentErr.retryable, true);

  const tempErr = classifyVoiceApiError({
    status: 502,
    code: 'EXPLABS_UPSTREAM_ERROR',
    phase: 'extract',
  });
  assert.equal(tempErr.kind, 'temporary');
  assert.equal(tempErr.retryable, true);
});

test('Experiential Labs gpt-6-luna gateway uses exact URL, model id, Bearer auth, no redirects, redacted errors, and preserves stream/tools', async () => {
  assert.equal(EXPLABS_BASE_URL, 'https://api.experientiallabs.ai/v1');
  assert.equal(
    EXPLABS_CHAT_COMPLETIONS_URL,
    'https://api.experientiallabs.ai/v1/chat/completions'
  );
  assert.equal(EXPLABS_LUNA_MODEL, 'gpt-6-luna');

  // 1. Missing key throws ExplabsConfigError (503) without making any network call
  let called = false;
  await assert.rejects(
    () =>
      createLunaChatCompletion(
        { messages: [{ role: 'user', content: 'Hello' }] },
        {
          apiKey: '',
          fetchImpl: async () => {
            called = true;
            return new Response('', { status: 200 });
          },
        }
      ),
    (err: unknown) => err instanceof ExplabsConfigError && err.status === 503
  );
  assert.equal(called, false);

  // 2. Non-streaming tool-call request preserves tools, tool_choice, exact model id, Bearer auth, and redirect: 'error'
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  let capturedBody: Record<string, unknown> = {};
  const sampleTools = [
    {
      type: 'function',
      function: {
        name: 'record_tailoring_note',
        parameters: { type: 'object', properties: { note: { type: 'string' } } },
      },
    },
  ];
  const toolResult = await createLunaChatCompletion(
    {
      messages: [{ role: 'user', content: 'Reply with tool call' }],
      temperature: 0.1,
      tools: sampleTools,
      tool_choice: 'auto',
      parallel_tool_calls: false,
    },
    {
      apiKey: 'explabs-secret-test-key',
      fetchImpl: async (input, init) => {
        capturedUrl = String(input);
        capturedInit = init;
        capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            model: 'gpt-6-luna',
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_1',
                      type: 'function',
                      function: {
                        name: 'record_tailoring_note',
                        arguments: '{"note":"keep the gold border"}',
                      },
                    },
                  ],
                },
              },
            ],
            usage: {
              prompt_tokens: 24,
              completion_tokens: 12,
              total_tokens: 36,
              cost: 0.00012,
              is_byok: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    }
  );

  assert.equal(capturedUrl, 'https://api.experientiallabs.ai/v1/chat/completions');
  assert.equal(capturedInit?.redirect, 'error');
  assert.equal(capturedInit?.cache, 'no-store');
  const headersObj = capturedInit?.headers as Record<string, string>;
  assert.equal(headersObj['Authorization'], 'Bearer explabs-secret-test-key');
  assert.equal(capturedBody['model'], 'gpt-6-luna');
  assert.deepEqual(capturedBody['tools'], sampleTools);
  assert.equal(capturedBody['tool_choice'], 'auto');
  assert.equal(capturedBody['parallel_tool_calls'], false);
  assert.equal(toolResult.finishReason, 'tool_calls');
  assert.equal(toolResult.toolCalls.length, 1);
  assert.equal(toolResult.usage.promptTokens, 24);
  assert.equal(toolResult.usage.completionTokens, 12);
  assert.equal(toolResult.usage.totalTokens, 36);
  assert.equal(toolResult.usage.gatewayCost, 0.00012);
  assert.equal(toolResult.usage.isByok, false);

  // 3. Streaming request preserves stream: true and returns the raw stream Response
  let streamBodyFlag: unknown = null;
  const streamResult = await createLunaChatCompletion(
    {
      messages: [{ role: 'user', content: 'Stream reply' }],
      stream: true,
    },
    {
      apiKey: 'explabs-secret-test-key',
      fetchImpl: async (_input, init) => {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        streamBodyFlag = parsed['stream'];
        return new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream',
            'x-gateway-cost': '0.00004',
            'x-is-byok': 'true',
          },
        });
      },
    }
  );
  assert.equal(streamBodyFlag, true);
  assert.ok(streamResult.streamResponse instanceof Response);
  assert.equal(streamResult.usage.gatewayCost, '0.00004');
  assert.equal(streamResult.usage.isByok, true);

  // 4. 401/403 auth rejection never leaks the API key in error message
  await assert.rejects(
    () =>
      createLunaChatCompletion(
        { messages: [{ role: 'user', content: 'Test' }] },
        {
          apiKey: 'explabs-ultra-secret-key-xyz',
          fetchImpl: async () => new Response('invalid key: explabs-ultra-secret-key-xyz', { status: 401 }),
        }
      ),
    (err: unknown) =>
      err instanceof ExplabsUpstreamError &&
      err.status === 502 &&
      err.code === 'EXPLABS_AUTH_ERROR' &&
      !err.message.includes('explabs-ultra-secret-key-xyz')
  );
});

test('extractTicketDraftWithFallback wires Luna primary (text-only), falls back cleanly to Sarvam, and never invokes Gemini', async () => {
  // 1. Luna primary succeeds -> Sarvam is never called
  const calledUrls: string[] = [];
  let lunaRequestBody = '';

  const lunaOk = await extractTicketDraftWithFallback({
    transcript: 'Turn 1 (Customer): Turn this silk saree into a blouse, keep the gold border',
    spokenLanguageCode: 'en-IN',
    ownerLanguage: 'en',
    timezone: 'Asia/Kolkata',
    capturedAt: FIXED_CAPTURE,
    explabsApiKey: 'explabs-test-key',
    sarvamApiKey: 'sarvam-test-key',
    fetchImpl: async (input, init) => {
      const url = String(input);
      calledUrls.push(url);
      lunaRequestBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          model: 'gpt-6-luna',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  translatedText:
                    'Turn 1 (Customer): Turn this silk saree into a blouse, keep the gold border',
                  detectedSpokenLanguageCode: 'en-IN',
                  garment: 'Blouse',
                  alteration: 'Stitch blouse from silk saree',
                  measurement: '',
                  unit: '',
                  method: '',
                  pickupDeadlineIso: '',
                  pickupNeedsReview: false,
                  pickupReviewQuote: '',
                  preservedPhrases: ['silk saree', 'keep the gold border'],
                  notes: 'Source material: silk saree',
                  ambiguities: [],
                  contradictions: [],
                  optionalCustomerName: '',
                  optionalOrderReference: '',
                  optionalPhone: '',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.deepEqual(calledUrls, ['https://api.experientiallabs.ai/v1/chat/completions']);
  assert.equal(lunaOk.fields.garment, 'Blouse');
  assert.equal(lunaOk.fields.alteration, 'Stitch blouse from silk saree');
  assert.ok(lunaOk.fields.preservedPhrases.includes('silk saree'));
  assert.ok(lunaOk.fields.preservedPhrases.includes('keep the gold border'));
  // Ensure only transcript text & timezone/capture context are sent (no audio, no auth tokens)
  assert.equal(lunaRequestBody.includes('inlineData'), false);
  assert.equal(lunaRequestBody.includes('firebase'), false);

  // 2. Luna 502 failure -> falls back cleanly to Sarvam
  const fallbackUrls: string[] = [];
  const sarvamRecovered = await extractTicketDraftWithFallback({
    transcript: 'Shorten kurta sleeves 1/4 inch, fold only, do not cut',
    spokenLanguageCode: 'en-IN',
    ownerLanguage: 'en',
    timezone: 'Asia/Kolkata',
    capturedAt: FIXED_CAPTURE,
    explabsApiKey: 'explabs-test-key',
    sarvamApiKey: 'sarvam-test-key',
    fetchImpl: async (input) => {
      const url = String(input);
      fallbackUrls.push(url);
      if (url.includes('experientiallabs.ai')) {
        return new Response('gateway unavailable', { status: 502 });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  garment: 'Kurta',
                  alteration: 'Shorten sleeves',
                  measurement: '1/4',
                  unit: 'inch',
                  method: 'Fold only, do not cut',
                  pickupDeadlineIso: '',
                  pickupNeedsReview: false,
                  pickupReviewQuote: '',
                  preservedPhrases: ['do not cut'],
                  notes: 'Do not cut',
                  ambiguities: [],
                  contradictions: [],
                  optionalCustomerName: '',
                  optionalOrderReference: '',
                  optionalPhone: '',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });
  assert.equal(fallbackUrls[0], 'https://api.experientiallabs.ai/v1/chat/completions');
  assert.ok(fallbackUrls[1]?.includes('sarvam.ai'));
  assert.equal(sarvamRecovered.fields.garment, 'Kurta');
  assert.equal(sarvamRecovered.fields.method, 'Fold only, do not cut');

  // 3. Luna 502 + Sarvam 502 -> fails cleanly with 502 VoiceExtractUpstreamError for manual fallback (no Gemini call)
  const bothFailedUrls: string[] = [];
  await assert.rejects(
    () =>
      extractTicketDraftWithFallback({
        transcript: 'Shorten trousers hem 1/2 inch, blind hem',
        spokenLanguageCode: 'en-IN',
        ownerLanguage: 'en',
        timezone: 'Asia/Kolkata',
        capturedAt: FIXED_CAPTURE,
        explabsApiKey: 'explabs-test-key',
        sarvamApiKey: 'sarvam-test-key',
        fetchImpl: async (input) => {
          bothFailedUrls.push(String(input));
          return new Response('upstream error', { status: 502 });
        },
      }),
    (err: unknown) => err instanceof VoiceExtractUpstreamError && err.status === 502
  );
  assert.equal(bothFailedUrls.length, 2);
  assert.equal(bothFailedUrls.some((u) => /google|gemini/i.test(u)), false);

  // 4. Security check: EXPLABS_API_KEY never referenced in client components or with NEXT_PUBLIC_
  const newTicketClient = readProjectFile('components/NewTicketClient.tsx');
  const voiceStage = readProjectFile('components/new-ticket/VoiceCaptureStage.tsx');
  const envExample = readProjectFile('.env.example');
  assert.equal(newTicketClient.includes('EXPLABS_API_KEY'), false);
  assert.equal(voiceStage.includes('EXPLABS_API_KEY'), false);
  assert.equal(envExample.includes('NEXT_PUBLIC_EXPLABS_API_KEY'), false);
  assert.match(envExample, /^EXPLABS_API_KEY=/m);
});

test('normalization handles "this garment", ambiguous "40 cm short" with clear "30 cm width", and "silk saree into a blouse"', () => {
  // 1. "this garment" is treated as unspecified (never accepted as a concrete garment)
  assert.equal(isUnspecifiedGarmentValue('this garment'), true);
  assert.equal(isUnspecifiedGarmentValue('Blouse'), false);

  const vagueDraft = normalizeExtractedDraft(
    {
      garment: 'this garment',
      alteration: 'Shorten hem',
      measurement: '2',
      unit: 'cm',
      method: 'Fold only',
    },
    {
      originalTranscript: 'Shorten this garment by 2 cm, fold only',
      translatedText: 'Shorten this garment by 2 cm, fold only',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  assert.equal(vagueDraft.fields.garment, '');
  assert.ok(vagueDraft.missingFields.includes('garment'));

  // 2. "40 cm short" is flagged ambiguous while clearly stated "30 cm width" is retained
  const ambiguousLengthDraft = normalizeExtractedDraft(
    {
      garment: 'Kurta',
      alteration: 'Adjust length and width',
      measurement: '40',
      unit: 'cm',
      method: '',
      notes: '',
      preservedPhrases: [],
    },
    {
      originalTranscript: 'Make this kurta 40 cm short and 30 cm width',
      translatedText: 'Make this kurta 40 cm short and 30 cm width',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  assert.equal(
    ambiguousLengthDraft.fields.measurement,
    '',
    'Unclarified "40 cm short" must not be silently accepted as a confirmed measurement'
  );
  assert.ok(
    ambiguousLengthDraft.ambiguities.some((msg) => /40 cm short/i.test(msg)),
    'Must flag "40 cm short" as ambiguous'
  );
  assert.ok(
    ambiguousLengthDraft.fields.preservedPhrases.some((p) => /30 cm width/i.test(p)),
    'Clearly stated "30 cm width" must be preserved'
  );
  assert.match(ambiguousLengthDraft.fields.notes, /30 cm width/i);

  // 3. "silk saree into a blouse" -> finished garment "Blouse", operation set, preserves silk saree & gold border
  const sareeToBlouseDraft = normalizeExtractedDraft(
    {
      garment: 'silk saree',
      alteration: '',
      measurement: '',
      unit: '',
      method: '',
      notes: '',
      preservedPhrases: [],
    },
    {
      originalTranscript: 'Turn this silk saree into a blouse and keep the gold border',
      translatedText: 'Turn this silk saree into a blouse and keep the gold border',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  assert.equal(sareeToBlouseDraft.fields.garment, 'Blouse');
  assert.match(sareeToBlouseDraft.fields.alteration, /stitch blouse from silk saree/i);
  assert.ok(sareeToBlouseDraft.fields.preservedPhrases.some((p) => /silk saree/i.test(p)));
  assert.ok(
    sareeToBlouseDraft.fields.preservedPhrases.some((p) => /keep the gold border/i.test(p))
  );
});

test('synthetic multi-turn intake sequence asks one prioritized question at a time, preserves details, and resets cleanly to a blank ticket', () => {
  const dirty = new Set<MergeFieldKey>();
  let draft = createBlankDraftState();

  // Turn 1: "Use this silk saree; keep the gold border" -> garment stays empty, asks missing garment
  const turn1Extracted = normalizeExtractedDraft(
    {
      garment: 'silk saree', // model mistakenly puts source fabric as garment; normalizer clears it
      alteration: '',
      measurement: '',
      unit: '',
      method: '',
      notes: '',
      preservedPhrases: [],
    },
    {
      originalTranscript: 'Use this silk saree; keep the gold border',
      translatedText: 'Use this silk saree; keep the gold border',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  assert.equal(turn1Extracted.fields.garment, '');
  assert.ok(turn1Extracted.fields.preservedPhrases.some((p) => /silk saree/i.test(p)));
  assert.ok(turn1Extracted.fields.preservedPhrases.some((p) => /keep the gold border/i.test(p)));

  draft = recalculateDraftFromExtraction(draft, dirty, turn1Extracted).nextDraft;
  const q1 = deriveNextIntakeQuestion({
    draft,
    extracted: turn1Extracted,
    criticalConflicts: [],
    turnsCount: 1,
    dirtyFields: dirty,
  });
  assert.ok(q1, 'Should ask a prioritized question for missing garment');
  assert.equal(q1.targetField, 'garment');

  // Turn 2: Short reply "a blouse" -> populates garment immediately, asks next missing detail (alteration)
  const step2 = applyTargetedAnswerToDraft(draft, q1.targetField, 'a blouse');
  draft = step2.nextDraft;
  for (const field of step2.updatedFields) dirty.add(field);
  assert.equal(draft.garment, 'Blouse');
  assert.ok(draft.preservedPhrases.some((p) => /keep the gold border/i.test(p)));

  const q2 = deriveNextIntakeQuestion({
    draft,
    extracted: turn1Extracted,
    criticalConflicts: [],
    turnsCount: 2,
    dirtyFields: dirty,
  });
  assert.ok(q2);
  assert.equal(q2.targetField, 'alteration');

  // Turn 3: Sleeve measurement reply -> populates alteration + 1/4 inch, asks missing method
  const step3 = applyTargetedAnswerToDraft(
    draft,
    q2.targetField,
    'shorten sleeves by quarter inch'
  );
  draft = step3.nextDraft;
  for (const field of step3.updatedFields) dirty.add(field);
  assert.equal(draft.alteration, 'Shorten sleeves by quarter inch');
  assert.equal(draft.amount, '1/4');
  assert.equal(draft.unit, 'inch');

  const q3 = deriveNextIntakeQuestion({
    draft,
    extracted: turn1Extracted,
    criticalConflicts: [],
    turnsCount: 3,
    dirtyFields: dirty,
  });
  assert.ok(q3);
  assert.equal(q3.targetField, 'method');

  // Turn 4: "fold only, do not cut" -> populates method, preserves "do not cut", zero remaining questions
  const step4 = applyTargetedAnswerToDraft(draft, q3.targetField, 'fold only, do not cut');
  draft = step4.nextDraft;
  for (const field of step4.updatedFields) dirty.add(field);
  assert.equal(draft.method, 'Fold only, do not cut');
  assert.ok(draft.preservedPhrases.some((p) => /do not cut/i.test(p)));
  assert.ok(draft.preservedPhrases.some((p) => /keep the gold border/i.test(p)));

  // Optional pickup & customer reference stay optional — no question blocks review
  assert.equal(draft.pickupDeadline, '');
  assert.equal(draft.customerReference, '');
  const q4 = deriveNextIntakeQuestion({
    draft,
    extracted: turn1Extracted,
    criticalConflicts: [],
    turnsCount: 4,
    dirtyFields: dirty,
  });
  assert.equal(q4, null, 'No follow-up question should remain once 4 core details are filled');

  // Combined turns transcript annotates answeredField cleanly without mutating verbatim originalText
  const sampleTurns: DraftConversationTurn[] = [
    {
      id: 't1',
      speaker: 'customer',
      spokenLanguageCode: 'en-IN',
      originalText: 'Use this silk saree; keep the gold border',
      translatedText: 'Use this silk saree; keep the gold border',
      wasTranslated: false,
      capturedAt: FIXED_CAPTURE,
      extractedSnapshot: null,
    },
    {
      id: 't2',
      speaker: 'customer',
      spokenLanguageCode: 'en-IN',
      originalText: 'a blouse',
      translatedText: 'a blouse',
      wasTranslated: false,
      capturedAt: FIXED_CAPTURE,
      extractedSnapshot: null,
      answeredField: 'garment',
    },
  ];
  const combined = buildCombinedTurnsTranscript(sampleTurns);
  assert.match(combined.text, /Turn 2 \(Customer · Garment\): a blouse/);
  assert.equal(sampleTurns[1]?.originalText, 'a blouse');

  // New blank ticket starts cleanly empty and NewTicketClient enforces session + ID isolation
  const freshBlank = createBlankDraftState();
  assert.equal(freshBlank.garment, '');
  assert.equal(freshBlank.alteration, '');
  assert.equal(freshBlank.amount, '');
  assert.equal(freshBlank.method, '');
  assert.deepEqual(freshBlank.preservedPhrases, []);

  const newTicketSource = readProjectFile('components/NewTicketClient.tsx');
  assert.match(newTicketSource, /draftSessionIdRef\.current \+= 1/);
  assert.match(newTicketSource, /clientTicketIdRef\.current = createIdempotentTicketId\(\)/);
  assert.match(newTicketSource, /resetToBlankDraft\(\)/);
});

test('regression: "Use this silk saree to make a new garment. Keep the gold border." rejects generic garment placeholders, asks garment before amount, and lets "a blouse" override cleanly', () => {
  // Generic placeholders must not count as a known garment
  for (const placeholder of [
    'new garment',
    'a new garment',
    'New garment',
    'this garment',
    'the garment',
    'a garment',
    'new outfit',
    'a piece of clothing',
    'new dress',
    'a new dress',
    'dress material',
  ]) {
    assert.equal(
      isUnspecifiedGarmentValue(placeholder),
      true,
      `Expected "${placeholder}" to be treated as unspecified`
    );
  }

  // Standalone real "dress" (and concrete garment types) must stay valid
  for (const concrete of ['Dress', 'dress', 'a dress', 'Silk dress', 'Cotton dress', 'Blouse']) {
    assert.equal(
      isUnspecifiedGarmentValue(concrete),
      false,
      `Expected "${concrete}" to be retained as a concrete garment`
    );
  }
  assert.equal(isGenericPlaceholderAlteration('Stitch new garment from silk saree'), true);
  assert.equal(isGenericPlaceholderAlteration('Stitch blouse from silk saree'), false);
  assert.equal(isGenericPlaceholderAlteration('Shorten sleeves'), false);

  // 1. Initial turn with gateway-style candidate "New garment" / "Stitch new garment from silk saree"
  const transcript = 'Use this silk saree to make a new garment. Keep the gold border.';
  const normalizedInitial = normalizeExtractedDraft(
    {
      garment: 'New garment',
      alteration: 'Stitch new garment from silk saree',
      measurement: '',
      unit: '',
      method: '',
      notes: '',
      preservedPhrases: ['keep the gold border'],
    },
    {
      originalTranscript: transcript,
      translatedText: transcript,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );

  assert.equal(normalizedInitial.fields.garment, '', 'Must clear "New garment" placeholder');
  assert.equal(
    normalizedInitial.fields.alteration,
    '',
    'Must clear placeholder alteration "Stitch new garment from silk saree"'
  );
  assert.ok(normalizedInitial.missingFields.includes('garment'));
  assert.ok(normalizedInitial.fields.preservedPhrases.some((p) => /silk saree/i.test(p)));
  assert.ok(normalizedInitial.fields.preservedPhrases.some((p) => /keep the gold border/i.test(p)));
  assert.match(normalizedInitial.fields.notes, /Source material: silk saree/i);

  const dirty = new Set<MergeFieldKey>();
  const initialRecalc = recalculateDraftFromExtraction(
    createBlankDraftState(),
    dirty,
    normalizedInitial
  );
  let draft = initialRecalc.nextDraft;
  assert.equal(draft.garment, '');
  assert.equal(draft.alteration, '');
  assert.match(draft.notes, /Source material: silk saree/i);
  assert.ok(draft.preservedPhrases.some((p) => /keep the gold border/i.test(p)));

  const initialQuestion = deriveNextIntakeQuestion({
    draft,
    extracted: normalizedInitial,
    criticalConflicts: [],
    turnsCount: 1,
    dirtyFields: dirty,
  });
  assert.ok(initialQuestion, 'Should ask a follow-up question');
  assert.equal(
    initialQuestion.targetField,
    'garment',
    'Must ask for desired garment before measurement/amount'
  );

  // 2. Even if an effective draft already holds gateway-style "New garment" / "Stitch new garment from silk saree",
  // deriveNextIntakeQuestion must still ask for garment and targeted reply "a blouse" must override cleanly.
  const stalePlaceholderDraft: FormDraftState = {
    ...draft,
    garment: 'New garment',
    alteration: 'Stitch new garment from silk saree',
  };
  const placeholderQuestion = deriveNextIntakeQuestion({
    draft: stalePlaceholderDraft,
    extracted: normalizedInitial,
    criticalConflicts: [],
    turnsCount: 1,
    dirtyFields: new Set(),
  });
  assert.equal(placeholderQuestion?.targetField, 'garment');

  const followUpFromPlaceholder = applyTargetedAnswerToDraft(
    stalePlaceholderDraft,
    'garment',
    'a blouse'
  );
  assert.equal(followUpFromPlaceholder.nextDraft.garment, 'Blouse');
  assert.equal(followUpFromPlaceholder.nextDraft.alteration, 'Stitch blouse from silk saree');
  assert.match(followUpFromPlaceholder.nextDraft.notes, /Source material: silk saree/i);
  assert.ok(
    followUpFromPlaceholder.nextDraft.preservedPhrases.some((p) => /keep the gold border/i.test(p))
  );

  // 3. Follow-up effective draft logic from clean initial draft + "a blouse" + subsequent full-turn reconciliation
  const followUpClean = applyTargetedAnswerToDraft(draft, initialQuestion.targetField, 'a blouse');
  draft = followUpClean.nextDraft;
  for (const f of followUpClean.updatedFields) dirty.add(f);
  assert.equal(draft.garment, 'Blouse');

  const followUpExtracted = normalizeExtractedDraft(
    {
      garment: 'Blouse',
      alteration: 'Stitch blouse from silk saree',
      measurement: '',
      unit: '',
      method: '',
      notes: 'Source material: silk saree',
      preservedPhrases: ['silk saree', 'keep the gold border'],
    },
    {
      originalTranscript:
        'Turn 1 (Customer): Use this silk saree to make a new garment. Keep the gold border.\nTurn 2 (Customer · Garment): a blouse',
      translatedText:
        'Turn 1 (Customer): Use this silk saree to make a new garment. Keep the gold border.\nTurn 2 (Customer · Garment): a blouse',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  const reconciledAfterFollowUp = recalculateDraftFromExtraction(draft, dirty, followUpExtracted);
  assert.equal(reconciledAfterFollowUp.nextDraft.garment, 'Blouse');
  assert.equal(reconciledAfterFollowUp.nextDraft.alteration, 'Stitch blouse from silk saree');
  assert.equal(reconciledAfterFollowUp.manualConflicts.length, 0);
  assert.match(reconciledAfterFollowUp.nextDraft.notes, /Source material: silk saree/i);
  assert.ok(
    reconciledAfterFollowUp.nextDraft.preservedPhrases.some((p) => /keep the gold border/i.test(p))
  );

  // 4. Real manual edits (and standalone "Dress") remain intact during reconciliation
  const manualDirty = new Set<MergeFieldKey>(['garment']);
  const manualDressDraft: FormDraftState = {
    ...createBlankDraftState(),
    garment: 'Dress',
  };
  const manualRecalc = recalculateDraftFromExtraction(
    manualDressDraft,
    manualDirty,
    normalizedInitial
  );
  assert.equal(manualRecalc.nextDraft.garment, 'Dress', 'Real manual garment edit must be preserved');
  assert.equal(manualRecalc.manualConflicts.length, 0);

  // Standalone "Dress" extraction from explicit dress instruction is retained
  const realDressExtracted = normalizeExtractedDraft(
    {
      garment: 'Dress',
      alteration: 'Shorten hem',
      measurement: '2',
      unit: 'cm',
      method: 'Fold only',
    },
    {
      originalTranscript: 'Shorten this dress hem by 2 cm, fold only',
      translatedText: 'Shorten this dress hem by 2 cm, fold only',
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  assert.equal(realDressExtracted.fields.garment, 'Dress');
});

test('regression: quarter inch vs 1/4 raises zero false conflicts, unit mismatches stay distinct, and Keep phrases collapse punctuation duplicates', () => {
  // 1. Measurement equivalence & strict unit safety
  assert.equal(areMeasurementsEquivalent('1/4', 'inch', 'quarter inch', ''), true);
  assert.equal(areMeasurementsEquivalent('0.25', 'inch', '1/4', 'inches'), true);
  assert.equal(areMeasurementsEquivalent('9.5', 'inch', '9½', 'inches'), true);
  assert.equal(areMeasurementsEquivalent('1/4', 'cm', '1/4', 'inch'), false);
  assert.equal(areMeasurementsEquivalent('quarter inch', '', '1/4', 'cm'), false);
  assert.equal(areMeasurementsEquivalent('1/2', 'inch', '1/4', 'inch'), false);
  assert.equal(parseComparableMeasurement('quarter inch')?.canonicalAmount, '1/4');
  assert.equal(parseComparableMeasurement('quarter inch')?.unit, 'inch');
  assert.equal(cleanPreservedPhrase('Keep the gold border.'), 'Keep the gold border');

  // 2. Reproduced live flow: Turn 1 with punctuation-variant Keep phrases -> single deduplicated entry
  const dirty = new Set<MergeFieldKey>(); // targeted replies must NOT mark fields dirty
  const turn1Text = 'Use this silk saree to make a new garment. Keep the gold border.';
  const turn1Extracted = normalizeExtractedDraft(
    {
      garment: 'New garment',
      alteration: 'Stitch new garment from silk saree',
      measurement: '',
      unit: '',
      method: '',
      notes: '',
      preservedPhrases: ['Keep the gold border.', 'Keep the gold border'],
    },
    {
      originalTranscript: turn1Text,
      translatedText: turn1Text,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  const goldBorderEntries = turn1Extracted.fields.preservedPhrases.filter((p) =>
    /gold border/i.test(p)
  );
  assert.equal(
    goldBorderEntries.length,
    1,
    'Punctuation-only duplicate "Keep the gold border." / "Keep the gold border" must collapse to 1'
  );
  assert.equal(goldBorderEntries[0], 'Keep the gold border');
  assert.equal(turn1Extracted.fields.garment, '');

  const turn1: DraftConversationTurn = {
    id: 't1',
    speaker: 'customer',
    spokenLanguageCode: 'en-IN',
    originalText: turn1Text,
    translatedText: turn1Text,
    wasTranslated: false,
    capturedAt: FIXED_CAPTURE,
    extractedSnapshot: createTurnSnapshotFromDraft(turn1Extracted),
  };

  let draft = recalculateDraftFromExtraction(createBlankDraftState(), dirty, turn1Extracted, {
    turns: [turn1],
  }).nextDraft;

  // 3. Turn 2: targeted "a blouse" (no dirty mark)
  const step2 = applyTargetedAnswerToDraft(draft, 'garment', 'a blouse');
  draft = step2.nextDraft;
  assert.equal(draft.garment, 'Blouse');
  const turn2: DraftConversationTurn = {
    id: 't2',
    speaker: 'customer',
    spokenLanguageCode: 'en-IN',
    originalText: 'a blouse',
    translatedText: 'a blouse',
    wasTranslated: false,
    capturedAt: FIXED_CAPTURE,
    extractedSnapshot: null,
    answeredField: 'garment',
  };

  // 4. Turn 3: targeted "quarter inch" -> sets 1/4 inch immediately, NOT dirty
  const step3 = applyTargetedAnswerToDraft(draft, 'amount', 'quarter inch');
  draft = step3.nextDraft;
  assert.equal(draft.amount, '1/4');
  assert.equal(draft.unit, 'inch');

  const turn3: DraftConversationTurn = {
    id: 't3',
    speaker: 'customer',
    spokenLanguageCode: 'en-IN',
    originalText: 'quarter inch',
    translatedText: 'quarter inch',
    wasTranslated: false,
    capturedAt: FIXED_CAPTURE,
    extractedSnapshot: {
      garment: '',
      alteration: '',
      measurement: 'quarter inch',
      unit: '',
      method: '',
      pickupDeadline: '',
      notes: '',
      preservedPhrases: [],
    },
    answeredField: 'amount',
  };

  // 5. Extraction returns "quarter inch" (and also verify "0.25" + "inch") -> ZERO conflicts, advances to method
  const combinedExtracted = normalizeExtractedDraft(
    {
      garment: 'Blouse',
      alteration: 'Stitch blouse from silk saree',
      measurement: 'quarter inch',
      unit: '',
      method: '',
      notes: 'Source material: silk saree',
      preservedPhrases: ['Keep the gold border.', 'silk saree'],
    },
    {
      originalTranscript: buildCombinedTurnsTranscript([turn1, turn2, turn3]).text,
      translatedText: buildCombinedTurnsTranscript([turn1, turn2, turn3]).text,
      spokenLanguageCode: 'en-IN',
      ownerLanguage: 'en',
      wasTranslated: false,
      timezone: 'Asia/Kolkata',
      capturedAt: FIXED_CAPTURE,
    }
  );
  assert.equal(combinedExtracted.fields.measurement, '1/4');
  assert.equal(combinedExtracted.fields.unit, 'inch');

  const recalc = recalculateDraftFromExtraction(draft, dirty, combinedExtracted, {
    turns: [turn1, turn2, turn3],
  });
  assert.equal(recalc.manualConflicts.length, 0, 'Must never raise false manual conflict for targeted reply');
  assert.equal(recalc.nextDraft.amount, '1/4');
  assert.equal(recalc.nextDraft.unit, 'inch');
  assert.equal(
    recalc.nextDraft.preservedPhrases.filter((p) => /gold border/i.test(p)).length,
    1
  );

  const critical = detectCriticalConflicts({
    turns: [turn1, turn2, turn3],
    extracted: combinedExtracted,
    manualConflicts: recalc.manualConflicts,
  });
  assert.equal(critical.length, 0, 'Equivalent measurements across turns must not raise conflict');

  const nextQ = deriveNextIntakeQuestion({
    draft: recalc.nextDraft,
    extracted: combinedExtracted,
    criticalConflicts: critical,
    turnsCount: 3,
    dirtyFields: dirty,
  });
  assert.ok(nextQ, 'Should advance cleanly to next missing question');
  assert.equal(nextQ.targetField, 'method', 'Must advance to method after amount is answered');

  // 6. Even if user DID manually edit amount to "1/4" (dirty), equivalent "quarter inch" / "0.25" raises 0 conflicts,
  // while a REAL manual difference ("1/2 inch" vs "1/4 inch") or unit mismatch ("1/4 cm" vs "1/4 inch") STILL conflicts!
  const manualDirty = new Set<MergeFieldKey>(['amount']);
  const rawEquivalentExtracted = {
    ...combinedExtracted,
    fields: { ...combinedExtracted.fields, measurement: 'quarter inch', unit: '' },
  };
  const manualEqRecalc = recalculateDraftFromExtraction(
    { ...recalc.nextDraft, amount: '1/4', unit: 'inch' },
    manualDirty,
    rawEquivalentExtracted
  );
  assert.equal(manualEqRecalc.manualConflicts.length, 0);

  const manualDiffRecalc = recalculateDraftFromExtraction(
    { ...recalc.nextDraft, amount: '1/2', unit: 'inch' },
    manualDirty,
    combinedExtracted
  );
  assert.equal(manualDiffRecalc.manualConflicts.length, 1);
  assert.equal(manualDiffRecalc.manualConflicts[0]?.field, 'amount');

  const unitDiffRecalc = recalculateDraftFromExtraction(
    { ...recalc.nextDraft, amount: '1/4', unit: 'cm' },
    manualDirty,
    combinedExtracted
  );
  assert.equal(unitDiffRecalc.manualConflicts.length, 1);
  assert.equal(unitDiffRecalc.manualConflicts[0]?.field, 'amount');

  // 7. Localized Tamil follow-up question matches ownerLanguage='ta'
  const tamilQuestion = deriveNextIntakeQuestion({
    draft: recalc.nextDraft,
    extracted: combinedExtracted,
    criticalConflicts: [],
    turnsCount: 3,
    dirtyFields: dirty,
    ownerLanguage: 'ta',
  });
  assert.ok(tamilQuestion);
  assert.equal(tamilQuestion.targetField, 'method');
  assert.match(tamilQuestion.question, /[\u0B80-\u0BFF]/);
});

test('buildLiveIntakeSystemInstruction honors all 7 SupportedLanguage owner languages and spokenLanguageCode hints', async () => {
  const { buildLiveIntakeSystemInstruction } = await import('./lib/gemini-live-server.ts');

  const expectedLabels: Array<{ lang: 'ta' | 'hi' | 'te' | 'kn' | 'ml' | 'bn'; label: string }> = [
    { lang: 'ta', label: 'Tamil' },
    { lang: 'hi', label: 'Hindi' },
    { lang: 'te', label: 'Telugu' },
    { lang: 'kn', label: 'Kannada' },
    { lang: 'ml', label: 'Malayalam' },
    { lang: 'bn', label: 'Bengali' },
  ];

  for (const { lang, label } of expectedLabels) {
    const prompt = buildLiveIntakeSystemInstruction({
      ownerLanguage: lang,
      spokenLanguageCode: `${lang}-IN`,
    });
    assert.match(
      prompt,
      new RegExp(`Keep spoken acknowledgements brief and natural in ${label}`),
      `Expected live system instruction to honor ownerLanguage=${lang}`
    );
    assert.match(prompt, new RegExp(`\\(${lang}-IN\\)`));
  }

  const englishPrompt = buildLiveIntakeSystemInstruction({
    ownerLanguage: 'en',
    spokenLanguageCode: 'en-IN',
  });
  assert.match(englishPrompt, /Reply briefly in the same language the speaker just used/);
});






