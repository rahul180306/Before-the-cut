#!/usr/bin/env node
/**
 * One-shot terminal smoke test for the Experiential Labs `gpt-6-luna` gateway client.
 *
 * Usage:
 *   node scripts/smoke-explabs-luna.mjs
 *
 * Security & privacy:
 * - Reads server-only `process.env.EXPLABS_API_KEY`; never echoes or logs the key.
 * - Sends ONE synthetic prompt with zero retries and zero real customer data.
 * - Prints ONLY the returned reply, token usage, and gateway_cost / is_byok if returned.
 */
import {
  createLunaChatCompletion,
  getExplabsApiKey,
} from '../lib/explabs-luna-server.ts';

const SYNTHETIC_PROMPT = 'Reply with exactly: Before the Cut gateway OK.';

async function main() {
  if (!getExplabsApiKey()) {
    console.log(
      'EXPLABS_API_KEY is not set in this server process — live Experiential gateway smoke test pending secure entry.'
    );
    process.exit(0);
  }

  try {
    const result = await createLunaChatCompletion({
      temperature: 0,
      max_tokens: 64,
      messages: [
        {
          role: 'user',
          content: SYNTHETIC_PROMPT,
        },
      ],
    });

    const output = {
      reply: result.content,
      prompt_tokens: result.usage.promptTokens,
      completion_tokens: result.usage.completionTokens,
      total_tokens: result.usage.totalTokens,
      ...(result.usage.gatewayCost !== null ? { gateway_cost: result.usage.gatewayCost } : {}),
      ...(result.usage.isByok !== null ? { is_byok: result.usage.isByok } : {}),
    };

    console.log(JSON.stringify(output, null, 2));
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : 'SMOKE_ERROR';
    const message = err instanceof Error ? err.message : 'Experiential gateway smoke test failed.';
    console.error(JSON.stringify({ code, error: message }, null, 2));
    process.exit(1);
  }
}

await main();
