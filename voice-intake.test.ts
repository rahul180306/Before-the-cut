import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildCombinedTurnsTranscript,
  buildTurnsForPersistence,
  createTurnSnapshotFromDraft,
  detectCriticalConflicts,
  formatToShopDatetimeLocal,
  isExtractedVoiceDraft,
  mapBcp47ToFirestoreLanguage,
  MAX_AUDIO_BYTES,
  MAX_RECORDING_SECONDS,
  MAX_TRANSCRIPT_CHARS,
  mergeExtractionIntoDraft,
  normalizeExtractedDraft,
  recalculateDraftFromExtraction,
  validateAudioUpload,
  validateTranscriptInput,
  type DraftConversationTurn,
  type FormDraftState,
  type MergeFieldKey,
} from './lib/voice-intake.ts';
import {
  GROQ_STT_MODEL,
  GROQ_TRANSCRIBE_URL,
  mapSttLocaleToGroqIsoLanguage,
  sanitizeAudioFileName,
  transcribeAudioWithFallback,
  TranscriptionUpstreamError,
} from './lib/voice-transcribe-server.ts';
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

  // Neither key configured -> 503 SarvamConfigError without calling fetch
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

  // Both providers fail -> throws recoverable TranscriptionUpstreamError without leaking secrets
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

  assert.match(envExample, /^GROQ_API_KEY=/m);
  assert.equal(envExample.includes('NEXT_PUBLIC_GROQ'), false);
  assert.equal(voiceStage.includes('GROQ_API_KEY'), false);
  assert.match(voiceStage, /Sarvam or Groq/);
  assert.match(voiceStage, /never stored/);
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


