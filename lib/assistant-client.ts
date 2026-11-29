import type { AppLocale } from './i18n/locales.ts';
import type { AssistantAskResponse } from './assistant-engine.ts';

export type AssistantClientErrorCode =
  | 'SESSION_REDIRECT'
  | 'AUTH_REQUIRED'
  | 'SERVER_UNAVAILABLE'
  | 'NON_JSON_RESPONSE'
  | 'INVALID_RESPONSE_SHAPE'
  | 'API_ERROR';

export interface ParsedApiFailure {
  ok: false;
  status: number;
  code: AssistantClientErrorCode | string;
  contentType: string;
  message: string;
}

export interface ParsedAssistantSuccess {
  ok: true;
  data: AssistantAskResponse;
}

export interface ParsedTranscribeSuccess {
  ok: true;
  transcript: string;
}

const VALID_ASSISTANT_MODES = new Set(['deterministic', 'luna', 'faq']);

export function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return mediaType === 'application/json' || mediaType.endsWith('+json');
}

function looksLikeHtmlBody(text: string): boolean {
  const head = text.trimStart().slice(0, 32).toLowerCase();
  return (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body') ||
    head.startsWith('<script')
  );
}

function isPreviewAuthRedirectUrl(url: string): boolean {
  return /\/__cookie_check\.html|\/__aistudio_auth_bridge|\/forbidden\.html|\/sign-in/i.test(url);
}

function isWarmupUrl(url: string): boolean {
  return /\/warmup\.html/i.test(url);
}

function sanitizeMediaType(contentType: string | null): string {
  if (!contentType) return 'unknown';
  return contentType.split(';', 1)[0]?.trim().toLowerCase().slice(0, 64) || 'unknown';
}

function formatNonJsonError(params: {
  status: number;
  redirected: boolean;
  url: string;
  contentType: string;
  bodyText: string;
  locale: AppLocale;
  serviceName: 'ask-luna' | 'voice-transcribe';
}): ParsedApiFailure {
  const { status, redirected, url, contentType, bodyText, locale, serviceName } = params;
  const isTa = locale === 'ta-IN';
  const label =
    serviceName === 'ask-luna'
      ? isTa
        ? 'லூனா உதவியாளர்'
        : 'Ask Luna'
      : isTa
        ? 'குரல் பதிவு சேவை'
        : 'Voice transcription';

  // 1. Preview / auth cookie bounce (302 -> /__cookie_check.html or upstream proxy 403 /forbidden.html)
  if (
    status === 302 ||
    status === 401 ||
    status === 403 ||
    (redirected && isPreviewAuthRedirectUrl(url)) ||
    /302 found|403 forbidden|cookie_check/i.test(bodyText.slice(0, 300))
  ) {
    return {
      ok: false,
      status,
      code: 'SESSION_REDIRECT',
      contentType,
      message: isTa
        ? `${label} API கோரிக்கையை முன்னோட்ட ப்ராக்ஸி தடுத்தது அல்லது அமர்வு புதுப்பிக்கப்பட வேண்டும் (HTTP ${status || 'redirect'}). பக்கத்தை மீண்டும் ஏற்றவும் அல்லது முன்னோட்டை புதிய தாவலில் திறந்து முயற்சிக்கவும்.`
        : `${label} could not reach the API because the preview proxy or sign-in session needs a refresh (HTTP ${status || 'redirect'}). Reload this page or open the preview in a new tab and try again.`,
    };
  }

  // 2. Server restarting / warmup / gateway 502-504 HTML page
  if (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    isWarmupUrl(url) ||
    /starting server|bad gateway|gateway time-?out|service unavailable/i.test(
      bodyText.slice(0, 300)
    )
  ) {
    return {
      ok: false,
      status,
      code: 'SERVER_UNAVAILABLE',
      contentType,
      message: isTa
        ? `${label} சேவையகம் தற்போது மறுதொடக்கம் ஆகிறது அல்லது கிடைக்கவில்லை (HTTP ${status}). சில விநாடிகள் கழித்து மீண்டும் முயற்சிக்கவும்.`
        : `${label} could not connect because the app server is restarting or temporarily unavailable (HTTP ${status}). Wait a few seconds and try again.`,
    };
  }

  // 3. Any other non-JSON/HTML fallback — never parse as JSON success
  return {
    ok: false,
    status,
    code: 'NON_JSON_RESPONSE',
    contentType,
    message: isTa
      ? `${label} எதிர்பாராத HTML/உரை பதிலைப் பெற்றது (HTTP ${status}, ${contentType}). பக்கத்தைப் புதுப்பித்து மீண்டும் முயற்சிக்கவும்.`
      : `${label} received a non-JSON response from the server (HTTP ${status}, ${contentType}) instead of API data. Reload the page and try again.`,
  };
}

async function readSafeJsonResponse(
  res: Response,
  locale: AppLocale,
  serviceName: 'ask-luna' | 'voice-transcribe'
): Promise<
  | { ok: true; status: number; payload: Record<string, unknown> }
  | ParsedApiFailure
> {
  const contentType = sanitizeMediaType(res.headers.get('content-type'));
  const rawText = await res.text().catch(() => '');

  // Reject HTML or non-JSON responses BEFORE JSON.parse — even if status is 200 (e.g. redirect to HTML)
  if (!isJsonContentType(contentType) || looksLikeHtmlBody(rawText)) {
    return formatNonJsonError({
      status: res.status,
      redirected: Boolean(res.redirected),
      url: res.url || '',
      contentType,
      bodyText: rawText,
      locale,
      serviceName,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      status: res.status,
      code: 'NON_JSON_RESPONSE',
      contentType,
      message:
        locale === 'ta-IN'
          ? `சேவையகப் பதிலைப் படிக்க முடியவில்லை (HTTP ${res.status}). மீண்டும் முயற்சிக்கவும்.`
          : `Could not read the server response (HTTP ${res.status}). Please try again.`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      status: res.status,
      code: 'INVALID_RESPONSE_SHAPE',
      contentType,
      message:
        locale === 'ta-IN'
          ? `சேவையகம் எதிர்பாராத பதில் வடிவத்தை அனுப்பியது (HTTP ${res.status}).`
          : `The server returned an unexpected response format (HTTP ${res.status}).`,
    };
  }

  return {
    ok: true,
    status: res.status,
    payload: parsed as Record<string, unknown>,
  };
}

/**
 * Safely parses `/api/assistant/ask` responses and guarantees an HTML/non-JSON
 * fallback can never masquerade as API success or leak raw `SyntaxError` text.
 */
export async function parseAssistantAskResponse(
  res: Response,
  locale: AppLocale
): Promise<ParsedAssistantSuccess | ParsedApiFailure> {
  const jsonResult = await readSafeJsonResponse(res, locale, 'ask-luna');
  if (!jsonResult.ok) {
    return jsonResult;
  }

  const { payload } = jsonResult;
  const serverError =
    typeof payload['error'] === 'string' && payload['error'].trim()
      ? payload['error'].trim()
      : '';
  const serverCode =
    typeof payload['code'] === 'string' && payload['code'].trim()
      ? payload['code'].trim()
      : 'API_ERROR';

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      code: serverCode,
      contentType: 'application/json',
      message:
        serverError ||
        (locale === 'ta-IN'
          ? `லூனா உதவியாளரால் பதிலளிக்க முடியவில்லை (HTTP ${res.status}).`
          : `Ask Luna could not complete your request (HTTP ${res.status}).`),
    };
  }

  const answer = typeof payload['answer'] === 'string' ? payload['answer'].trim() : '';
  const mode = typeof payload['mode'] === 'string' ? payload['mode'] : '';
  if (!answer || !VALID_ASSISTANT_MODES.has(mode)) {
    return {
      ok: false,
      status: res.status,
      code: 'INVALID_RESPONSE_SHAPE',
      contentType: 'application/json',
      message:
        locale === 'ta-IN'
          ? 'லூனா உதவியாளரிடமிருந்து முழுமையான பதில் கிடைக்கவில்லை. மீண்டும் முயற்சிக்கவும்.'
          : 'Ask Luna returned an incomplete response. Please try again.',
    };
  }

  const rawTicketRef =
    payload['ticketRef'] &&
    typeof payload['ticketRef'] === 'object' &&
    !Array.isArray(payload['ticketRef'])
      ? (payload['ticketRef'] as AssistantAskResponse['ticketRef'])
      : undefined;

  return {
    ok: true,
    data: {
      answer,
      mode: mode as AssistantAskResponse['mode'],
      provenance:
        typeof payload['provenance'] === 'string' ? payload['provenance'] : '',
      checkedAt:
        typeof payload['checkedAt'] === 'string'
          ? payload['checkedAt']
          : new Date().toISOString(),
      ...(rawTicketRef ? { ticketRef: rawTicketRef } : {}),
      linkedTickets: Array.isArray(payload['linkedTickets'])
        ? (payload['linkedTickets'] as AssistantAskResponse['linkedTickets'])
        : [],
      referencedTicketIds: Array.isArray(payload['referencedTicketIds'])
        ? (payload['referencedTicketIds'] as string[])
        : [],
      ...(typeof payload['notice'] === 'string' && payload['notice'].trim()
        ? { notice: payload['notice'].trim() }
        : {}),
    },
  };
}

/**
 * Safely parses `/api/voice/transcribe` responses for Ask Luna push-to-talk.
 */
export async function parseVoiceTranscribeResponse(
  res: Response,
  locale: AppLocale
): Promise<ParsedTranscribeSuccess | ParsedApiFailure> {
  const jsonResult = await readSafeJsonResponse(res, locale, 'voice-transcribe');
  if (!jsonResult.ok) {
    return jsonResult;
  }

  const { payload } = jsonResult;
  const serverError =
    typeof payload['error'] === 'string' && payload['error'].trim()
      ? payload['error'].trim()
      : '';
  const serverCode =
    typeof payload['code'] === 'string' && payload['code'].trim()
      ? payload['code'].trim()
      : 'API_ERROR';

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      code: serverCode,
      contentType: 'application/json',
      message:
        serverError ||
        (locale === 'ta-IN'
          ? `குரலை எழுத்தாக மாற்ற முடியவில்லை (HTTP ${res.status}).`
          : `Could not transcribe voice input right now (HTTP ${res.status}).`),
    };
  }

  const transcript =
    typeof payload['transcript'] === 'string' ? payload['transcript'].trim() : '';
  if (!transcript) {
    return {
      ok: false,
      status: res.status,
      code: 'INVALID_RESPONSE_SHAPE',
      contentType: 'application/json',
      message:
        locale === 'ta-IN'
          ? 'குரல் தெளிவாகப் பதிவாகவில்லை. மீண்டும் பேசுங்கள் அல்லது தட்டச்சு செய்யுங்கள்.'
          : 'No speech was detected. Please speak again or type your question.',
    };
  }

  return {
    ok: true,
    transcript,
  };
}

export async function parseTtsAudioResponse(
  res: Response,
  locale: AppLocale
): Promise<{ ok: true; blob: Blob } | ParsedApiFailure> {
  const contentType = sanitizeMediaType(res.headers.get('content-type'));
  if (res.ok && contentType.startsWith('audio/')) {
    const blob = await res.blob();
    if (blob.size > 44) {
      return { ok: true, blob };
    }
    return {
      ok: false,
      status: res.status,
      code: 'INVALID_RESPONSE_SHAPE',
      contentType,
      message:
        locale === 'ta-IN'
          ? 'குரல் ஒலி வெற்றியாகத் திரும்பவில்லை. மீண்டும் முயற்சிக்கவும்.'
          : 'Audio playback returned an empty clip. Please try again.',
    };
  }

  const jsonResult = await readSafeJsonResponse(res, locale, 'ask-luna');
  if (!jsonResult.ok) {
    return jsonResult;
  }
  const serverError =
    typeof jsonResult.payload['error'] === 'string' && jsonResult.payload['error'].trim()
      ? jsonResult.payload['error'].trim()
      : '';
  const serverCode =
    typeof jsonResult.payload['code'] === 'string' && jsonResult.payload['code'].trim()
      ? jsonResult.payload['code'].trim()
      : 'TTS_ERROR';
  return {
    ok: false,
    status: res.status,
    code: serverCode,
    contentType: 'application/json',
    message:
      serverError ||
      (locale === 'ta-IN'
        ? `குரல் ஒலியை இயக்க முடியவில்லை (HTTP ${res.status}).`
        : `Could not play audio right now (HTTP ${res.status}).`),
  };
}
