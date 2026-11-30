/**
 * Local zero-network diagnostic for Before the Cut voice STT provider routing.
 *
 * Exercises the real `transcribeAudioWithFallback` implementation with injected
 * mock providers and dummy keys. Never reads real secrets, never makes network
 * requests, and never prints environment variables, auth headers, transcripts,
 * or key values.
 *
 * Run via: npm run diagnose:voice-fallback
 */
import assert from 'node:assert/strict';
import {
  GEMINI_TRANSCRIBE_MODEL,
  GeminiAudioUpstreamError,
} from '../lib/gemini-audio-server.ts';
import { SarvamConfigError, SarvamUpstreamError } from '../lib/sarvam-server.ts';
import {
  transcribeAudioWithFallback,
  TranscriptionConfigError,
  type VoiceSttProviderChoice,
} from '../lib/voice-transcribe-server.ts';

const SAMPLE_AUDIO = new Uint8Array(1024).fill(7).buffer;
const DUMMY_GEMINI_KEY = 'dummy-gemini-key-for-local-diagnostic';
const DUMMY_SARVAM_KEY = 'dummy-sarvam-key-for-local-diagnostic';
const DUMMY_GROQ_KEY = 'dummy-groq-key-for-local-diagnostic';
const EXPECTED_SYNTHETIC_TEXT = 'Synthetic test clip ok.';

interface ScenarioResult {
  name: string;
  order: string[];
  outcome: string;
}

async function runDiagnostics(): Promise<void> {
  // Guard global fetch so any accidental real network attempt fails immediately
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('Diagnostic guard blocked an unexpected outbound network call.');
  }) as typeof fetch;

  const savedEnv = {
    VOICE_STT_PROVIDER: process.env.VOICE_STT_PROVIDER,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    SARVAM_API_KEY: process.env.SARVAM_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
  };

  const results: ScenarioResult[] = [];

  try {
    // -------------------------------------------------------------------------
    // 1. Absent VOICE_STT_PROVIDER + dummy keys: Gemini fail -> Sarvam fail -> Groq success
    // -------------------------------------------------------------------------
    delete process.env.VOICE_STT_PROVIDER;
    process.env.GEMINI_API_KEY = DUMMY_GEMINI_KEY;
    process.env.SARVAM_API_KEY = DUMMY_SARVAM_KEY;
    process.env.GROQ_API_KEY = DUMMY_GROQ_KEY;

    const order1: string[] = [];
    const res1 = await transcribeAudioWithFallback({
      audioBuffer: SAMPLE_AUDIO,
      mimeType: 'audio/webm',
      fileName: 'diag.webm',
      languageCode: 'en-IN',
      geminiTranscribeImpl: async () => {
        order1.push('gemini');
        throw new GeminiAudioUpstreamError(502, 'Simulated Gemini failure', 'GEMINI_UPSTREAM_ERROR');
      },
      sarvamTranscribeImpl: async () => {
        order1.push('sarvam');
        throw new SarvamUpstreamError(503, 'Simulated Sarvam failure', 'SARVAM_UPSTREAM_ERROR');
      },
      groqTranscribeImpl: async () => {
        order1.push('groq');
        return { transcript: EXPECTED_SYNTHETIC_TEXT, detectedLanguageCode: 'en-IN' };
      },
    });
    assert.deepEqual(order1, ['gemini', 'sarvam', 'groq']);
    assert.equal(res1.provider, 'groq');
    assert.equal(res1.transcript, EXPECTED_SYNTHETIC_TEXT);
    assert.equal(res1.detectedLanguageCode, 'en-IN');
    results.push({
      name: 'Absent VOICE_STT_PROVIDER: Gemini fail -> Sarvam fail -> Groq success',
      order: order1,
      outcome: `resolved=${res1.provider}`,
    });

    // -------------------------------------------------------------------------
    // 2. Whitespace VOICE_STT_PROVIDER + dummy keys: Gemini primary success
    // -------------------------------------------------------------------------
    process.env.VOICE_STT_PROVIDER = '   ';
    const order2: string[] = [];
    const res2 = await transcribeAudioWithFallback({
      audioBuffer: SAMPLE_AUDIO,
      mimeType: 'audio/webm',
      languageCode: 'ta-IN',
      geminiTranscribeImpl: async () => {
        order2.push('gemini');
        return { transcript: EXPECTED_SYNTHETIC_TEXT, detectedLanguageCode: 'ta-IN' };
      },
      sarvamTranscribeImpl: async () => {
        order2.push('sarvam');
        return { transcript: 'unused', detectedLanguageCode: 'ta-IN' };
      },
      groqTranscribeImpl: async () => {
        order2.push('groq');
        return { transcript: 'unused', detectedLanguageCode: 'ta-IN' };
      },
    });
    assert.deepEqual(order2, ['gemini']);
    assert.equal(res2.provider, GEMINI_TRANSCRIBE_MODEL);
    assert.equal(res2.transcript, EXPECTED_SYNTHETIC_TEXT);
    results.push({
      name: 'Whitespace VOICE_STT_PROVIDER: auto prefers Gemini first',
      order: order2,
      outcome: `resolved=${res2.provider}`,
    });

    // -------------------------------------------------------------------------
    // 3. Missing GEMINI_API_KEY: skips Gemini -> Sarvam fail -> Groq success
    // -------------------------------------------------------------------------
    delete process.env.VOICE_STT_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    process.env.SARVAM_API_KEY = DUMMY_SARVAM_KEY;
    process.env.GROQ_API_KEY = DUMMY_GROQ_KEY;

    const order3: string[] = [];
    const res3 = await transcribeAudioWithFallback({
      audioBuffer: SAMPLE_AUDIO,
      mimeType: 'audio/webm',
      languageCode: 'en-IN',
      geminiTranscribeImpl: async () => {
        order3.push('gemini');
        return { transcript: 'must-not-run', detectedLanguageCode: 'en-IN' };
      },
      sarvamTranscribeImpl: async () => {
        order3.push('sarvam');
        throw new SarvamUpstreamError(429, 'Simulated Sarvam rate limit', 'RATE_LIMITED');
      },
      groqTranscribeImpl: async () => {
        order3.push('groq');
        return { transcript: EXPECTED_SYNTHETIC_TEXT, detectedLanguageCode: 'en-IN' };
      },
    });
    assert.deepEqual(order3, ['sarvam', 'groq']);
    assert.equal(res3.provider, 'groq');
    assert.equal(res3.transcript, EXPECTED_SYNTHETIC_TEXT);
    results.push({
      name: 'Missing GEMINI_API_KEY: skips Gemini -> Sarvam -> Groq',
      order: order3,
      outcome: `resolved=${res3.provider}`,
    });

    // -------------------------------------------------------------------------
    // 4. All keys missing: returns 503 config error with zero provider calls
    // -------------------------------------------------------------------------
    delete process.env.GEMINI_API_KEY;
    delete process.env.SARVAM_API_KEY;
    delete process.env.GROQ_API_KEY;

    const order4: string[] = [];
    await assert.rejects(
      () =>
        transcribeAudioWithFallback({
          audioBuffer: SAMPLE_AUDIO,
          mimeType: 'audio/webm',
          languageCode: 'en-IN',
          geminiTranscribeImpl: async () => {
            order4.push('gemini');
            return { transcript: 'x', detectedLanguageCode: 'en-IN' };
          },
          sarvamTranscribeImpl: async () => {
            order4.push('sarvam');
            return { transcript: 'x', detectedLanguageCode: 'en-IN' };
          },
          groqTranscribeImpl: async () => {
            order4.push('groq');
            return { transcript: 'x', detectedLanguageCode: 'en-IN' };
          },
        }),
      (err: unknown) => err instanceof SarvamConfigError && err.status === 503
    );
    assert.deepEqual(order4, []);
    results.push({
      name: 'All keys missing: 503 config error, zero upstream calls',
      order: order4,
      outcome: 'error=TRANSCRIPTION_NOT_CONFIGURED(503)',
    });

    // -------------------------------------------------------------------------
    // 5. Explicit valid override (VOICE_STT_PROVIDER="sarvam") runs Sarvam first
    // -------------------------------------------------------------------------
    process.env.VOICE_STT_PROVIDER = 'sarvam';
    process.env.GEMINI_API_KEY = DUMMY_GEMINI_KEY;
    process.env.SARVAM_API_KEY = DUMMY_SARVAM_KEY;
    process.env.GROQ_API_KEY = DUMMY_GROQ_KEY;

    const order5: string[] = [];
    const res5 = await transcribeAudioWithFallback({
      audioBuffer: SAMPLE_AUDIO,
      mimeType: 'audio/webm',
      languageCode: 'ta-IN',
      geminiTranscribeImpl: async () => {
        order5.push('gemini');
        return { transcript: 'unused', detectedLanguageCode: 'ta-IN' };
      },
      sarvamTranscribeImpl: async () => {
        order5.push('sarvam');
        return { transcript: EXPECTED_SYNTHETIC_TEXT, detectedLanguageCode: 'ta-IN' };
      },
      groqTranscribeImpl: async () => {
        order5.push('groq');
        return { transcript: 'unused', detectedLanguageCode: 'ta-IN' };
      },
    });
    assert.deepEqual(order5, ['sarvam']);
    assert.equal(res5.provider, 'sarvam');
    results.push({
      name: 'Explicit override VOICE_STT_PROVIDER=sarvam: Sarvam first',
      order: order5,
      outcome: `resolved=${res5.provider}`,
    });

    // -------------------------------------------------------------------------
    // 6. Invalid VOICE_STT_PROVIDER: sanitized config error, zero calls, no value leak
    // -------------------------------------------------------------------------
    const invalidSentinel = 'bogus-provider-sentinel-999';
    process.env.VOICE_STT_PROVIDER = invalidSentinel;

    const order6: string[] = [];
    await assert.rejects(
      () =>
        transcribeAudioWithFallback({
          audioBuffer: SAMPLE_AUDIO,
          mimeType: 'audio/webm',
          languageCode: 'en-IN',
          geminiTranscribeImpl: async () => {
            order6.push('gemini');
            return { transcript: 'x', detectedLanguageCode: 'en-IN' };
          },
          sarvamTranscribeImpl: async () => {
            order6.push('sarvam');
            return { transcript: 'x', detectedLanguageCode: 'en-IN' };
          },
          groqTranscribeImpl: async () => {
            order6.push('groq');
            return { transcript: 'x', detectedLanguageCode: 'en-IN' };
          },
        }),
      (err: unknown) => {
        assert.ok(err instanceof TranscriptionConfigError);
        assert.equal(err.code, 'INVALID_STT_PROVIDER_CONFIG');
        assert.equal(err.status, 503);
        assert.equal(err.message.includes(invalidSentinel), false);
        assert.equal(err.message.includes(DUMMY_GEMINI_KEY), false);
        assert.equal(err.message.includes(DUMMY_SARVAM_KEY), false);
        assert.equal(err.message.includes(DUMMY_GROQ_KEY), false);
        return true;
      }
    );
    assert.deepEqual(order6, []);
    results.push({
      name: 'Invalid VOICE_STT_PROVIDER: sanitized error, zero upstream calls',
      order: order6,
      outcome: 'error=INVALID_STT_PROVIDER_CONFIG(503)',
    });

    // -------------------------------------------------------------------------
    // 7. Invalid explicit request provider override: 400 error, zero calls
    // -------------------------------------------------------------------------
    delete process.env.VOICE_STT_PROVIDER;
    const order7: string[] = [];
    await assert.rejects(
      () =>
        transcribeAudioWithFallback({
          audioBuffer: SAMPLE_AUDIO,
          mimeType: 'audio/webm',
          languageCode: 'en-IN',
          preferredProvider: 'invalid-request-engine' as VoiceSttProviderChoice,
          geminiTranscribeImpl: async () => {
            order7.push('gemini');
            return { transcript: 'x', detectedLanguageCode: 'en-IN' };
          },
        }),
      (err: unknown) => {
        assert.ok(err instanceof TranscriptionConfigError);
        assert.equal(err.code, 'INVALID_STT_PROVIDER');
        assert.equal(err.status, 400);
        assert.equal(err.message.includes('invalid-request-engine'), false);
        return true;
      }
    );
    assert.deepEqual(order7, []);
    results.push({
      name: 'Invalid request provider: 400 sanitized error, zero calls',
      order: order7,
      outcome: 'error=INVALID_STT_PROVIDER(400)',
    });

    console.log('Voice STT fallback diagnostic: PASS (' + results.length + '/' + results.length + ' scenarios)');
    for (const item of results) {
      const trace = item.order.length > 0 ? item.order.join(' -> ') : 'none';
      console.log(`  [PASS] ${item.name} | calls: ${trace} | ${item.outcome}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (savedEnv.VOICE_STT_PROVIDER === undefined) {
      delete process.env.VOICE_STT_PROVIDER;
    } else {
      process.env.VOICE_STT_PROVIDER = savedEnv.VOICE_STT_PROVIDER;
    }
    if (savedEnv.GEMINI_API_KEY === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = savedEnv.GEMINI_API_KEY;
    }
    if (savedEnv.SARVAM_API_KEY === undefined) {
      delete process.env.SARVAM_API_KEY;
    } else {
      process.env.SARVAM_API_KEY = savedEnv.SARVAM_API_KEY;
    }
    if (savedEnv.GROQ_API_KEY === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = savedEnv.GROQ_API_KEY;
    }
  }
}

runDiagnostics().catch((err: unknown) => {
  const code = err instanceof Error ? err.name : 'Error';
  console.error(`Voice STT fallback diagnostic: FAIL (${code})`);
  process.exit(1);
});
