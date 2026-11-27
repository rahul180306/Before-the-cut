import type { AlterationFields, SupportedLanguage } from './types';

export const MAX_RECORDING_SECONDS = 25; // Strictly below Sarvam's 30s synchronous STT limit
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB max upload size
export const MIN_AUDIO_BYTES = 256; // Reject empty / silent header-only blobs
export const MAX_TRANSCRIPT_CHARS = 2000; // Matches Firestore revision text limit and Sarvam translate cap

export const SUPPORTED_STT_LANGUAGES = [
  { code: 'unknown', label: 'Auto-detect language' },
  { code: 'ta-IN', label: 'Tamil (தமிழ்)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'hi-IN', label: 'Hindi (हिन्दी)' },
  { code: 'ml-IN', label: 'Malayalam (മലയാളം)' },
  { code: 'te-IN', label: 'Telugu (తెలుగు)' },
  { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'bn-IN', label: 'Bengali (বাংলা)' },
] as const;

export type SarvamSttLanguageCode = (typeof SUPPORTED_STT_LANGUAGES)[number]['code'];

const SUPPORTED_STT_LANGUAGE_SET = new Set<string>(
  SUPPORTED_STT_LANGUAGES.map((item) => item.code)
);

export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/m4a',
  'audio/x-m4a',
] as const;

const ALLOWED_AUDIO_MIME_SET = new Set<string>(ALLOWED_AUDIO_MIME_TYPES);

export const PREFERRED_RECORDER_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export const FORM_UNIT_OPTIONS = ['inch', 'cm', 'mm', 'fingers', 'custom'] as const;

export interface OptionalCustomerMention {
  name: string;
  orderReference: string;
  phone: string;
}

export interface ExtractedVoiceDraft {
  originalTranscript: string;
  translatedText: string;
  spokenLanguageCode: string;
  spokenLanguage: SupportedLanguage;
  translatedLanguage: SupportedLanguage;
  wasTranslated: boolean;
  fields: AlterationFields;
  missingFields: string[];
  ambiguities: string[];
  contradictions: string[];
  pickupNeedsReview: boolean;
  pickupReviewQuote: string;
  optionalCustomerMention: OptionalCustomerMention;
  capturedAt: string;
}

export type MergeFieldKey =
  | 'garment'
  | 'alteration'
  | 'amount'
  | 'unit'
  | 'method'
  | 'pickupDeadline'
  | 'notes';

export interface FormDraftState {
  customerReference: string;
  garment: string;
  alteration: string;
  amount: string;
  unit: string;
  customUnit: string;
  method: string;
  pickupDeadline: string;
  notes: string;
  preservedPhrases: string[];
}

export interface FieldConflict {
  field: MergeFieldKey;
  label: string;
  currentValue: string;
  extractedValue: string;
}

export interface MergeDraftResult {
  nextDraft: FormDraftState;
  appliedFields: MergeFieldKey[];
  conflicts: FieldConflict[];
}

export function isExtractedVoiceDraft(value: unknown): value is ExtractedVoiceDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj.error === 'string' && obj.error.trim().length > 0) {
    return false;
  }
  if (typeof obj.originalTranscript !== 'string' || typeof obj.translatedText !== 'string') {
    return false;
  }
  if (!obj.fields || typeof obj.fields !== 'object' || Array.isArray(obj.fields)) {
    return false;
  }
  if (
    !Array.isArray(obj.missingFields) ||
    !Array.isArray(obj.ambiguities) ||
    !Array.isArray(obj.contradictions)
  ) {
    return false;
  }
  if (
    !obj.optionalCustomerMention ||
    typeof obj.optionalCustomerMention !== 'object' ||
    Array.isArray(obj.optionalCustomerMention)
  ) {
    return false;
  }
  return true;
}

function clamp(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function normalizeAudioMime(mime: string | null | undefined): string {
  if (!mime || typeof mime !== 'string') return '';
  return mime.split(';')[0].trim().toLowerCase();
}

export function isSupportedAudioMime(mime: string | null | undefined): boolean {
  const normalized = normalizeAudioMime(mime);
  return Boolean(normalized) && ALLOWED_AUDIO_MIME_SET.has(normalized);
}

export function fileExtensionForAudioMime(mime: string): string {
  const normalized = normalizeAudioMime(mime);
  switch (normalized) {
    case 'audio/ogg':
      return 'ogg';
    case 'audio/mp4':
    case 'audio/m4a':
    case 'audio/x-m4a':
      return 'm4a';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    case 'audio/aac':
      return 'aac';
    default:
      return 'webm';
  }
}

export function validateAudioUpload(
  size: number,
  mime: string | null | undefined
): { ok: true; normalizedMime: string } | { ok: false; error: string } {
  if (!Number.isFinite(size) || size <= 0) {
    return {
      ok: false,
      error: 'The recorded audio clip is empty. Please try recording again or type the instruction below.',
    };
  }
  if (size < MIN_AUDIO_BYTES) {
    return {
      ok: false,
      error: 'The audio clip was too short to transcribe. Hold for a second after speaking, or type below.',
    };
  }
  if (size > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      error: 'Audio clip is too large (max 5 MB). Keep recordings brief (under 25 seconds).',
    };
  }
  const normalizedMime = normalizeAudioMime(mime);
  if (!isSupportedAudioMime(normalizedMime)) {
    return {
      ok: false,
      error: 'This browser audio format is not supported for transcription. You can type, paste, or dictate below.',
    };
  }
  return { ok: true, normalizedMime };
}

export function validateTranscriptInput(
  text: unknown
): { ok: true; transcript: string } | { ok: false; error: string } {
  if (typeof text !== 'string') {
    return { ok: false, error: 'Please enter or record a customer instruction before extracting.' };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, error: 'The transcript is empty. Record, dictate, or type an instruction first.' };
  }
  if (trimmed.length > MAX_TRANSCRIPT_CHARS) {
    return {
      ok: false,
      error: `Transcript must be ${MAX_TRANSCRIPT_CHARS} characters or fewer before extracting.`,
    };
  }
  return { ok: true, transcript: trimmed };
}

export function isValidSttLanguageCode(code: unknown): code is SarvamSttLanguageCode {
  return typeof code === 'string' && SUPPORTED_STT_LANGUAGE_SET.has(code);
}

export function isValidOwnerLanguage(lang: unknown): lang is SupportedLanguage {
  return lang === 'en' || lang === 'ta';
}

export function mapBcp47ToFirestoreLanguage(
  code: string | null | undefined,
  transcript?: string
): SupportedLanguage {
  if (code === 'ta-IN' || code === 'ta') return 'ta';
  if (transcript && /[\u0B80-\u0BFF]/.test(transcript)) return 'ta';
  return 'en';
}

export function getLanguageDisplayLabel(code: string | null | undefined): string {
  if (!code || code === 'unknown') return 'Auto-detected';
  const match = SUPPORTED_STT_LANGUAGES.find((item) => item.code === code);
  if (match) return match.label;
  if (code === 'en') return 'English';
  if (code === 'ta') return 'Tamil (தமிழ்)';
  return code;
}

export function formatToShopDatetimeLocal(
  isoString: string | null | undefined,
  timezone: string = 'Asia/Kolkata'
): string {
  if (!isoString) return '';
  const trimmed = isoString.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return '';

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);

    const lookup = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const y = lookup('year');
    const m = lookup('month');
    const d = lookup('day');
    const h = lookup('hour') === '24' ? '00' : lookup('hour');
    const min = lookup('minute');
    if (!y || !m || !d || !h || !min) return '';
    return `${y}-${m}-${d}T${h}:${min}`;
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
}

const NON_CUT_PATTERNS: RegExp[] = [
  /\bdo\s+not\s+cut\b/i,
  /\bdon['’]?t\s+cut\b/i,
  /\bno\s+cut(?:ting)?\b/i,
  /\bwithout\s+cut(?:ting)?\b/i,
  /\bnever\s+cut\b/i,
  /\bdo\s+not\s+trim\b/i,
  /\bdon['’]?t\s+trim\b/i,
  /\bfold\s+only\b/i,
  /\bjust\s+fold\b/i,
  /\bonly\s+fold\b/i,
  /வெட்ட\s*வேண்டாம்/,
  /வெட்டாதீங்க/,
  /வெட்டாதே/,
  /मत\s*काट/,
  /काटना\s*मत/,
  /बिना\s*काटे/,
];

const EXPLICIT_CUT_PATTERNS: RegExp[] = [
  /\bcut\b/i,
  /\btrim\b/i,
  /\bchop\b/i,
  /வெட்டு/,
  /வெட்டி/,
  /काट/,
];

const RELATIVE_PICKUP_PATTERNS: RegExp[] = [
  /\btomorrow(?:\s+(?:morning|afternoon|evening|night|around\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?\b/i,
  /\btoday(?:\s+(?:morning|afternoon|evening|night))?\b/i,
  /\btonight\b/i,
  /\bday\s+after\s+tomorrow\b/i,
  /\bnext\s+(?:week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
  /\bthis\s+(?:evening|afternoon|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
  /\bby\s+(?:evening|morning|afternoon|night|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
  /\b(?:on\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:morning|afternoon|evening|night))?\b/i,
  /நாளை(?:\s*(?:காலை|மதியம்|மாலை|இரவு))?/,
  /இன்று(?:\s*(?:மாலை|இரவு))?/,
  /कल(?:\s*(?:सुबह|दोपहर|शाम|रात))?/,
  /आज\s*(?:शाम|रात)?/,
];

const EXPLICIT_CALENDAR_DATE_PATTERN =
  /(?:\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?\b)/i;

const EXPLICIT_CLOCK_TIME_PATTERN =
  /(?:\b\d{1,2}:\d{2}\s*(?:am|pm)?\b|\b\d{1,2}\s*(?:am|pm)\b)/i;

export function hasNonCutConstraint(text: string): boolean {
  return NON_CUT_PATTERNS.some((pattern) => pattern.test(text));
}

export function hasExplicitCutMention(text: string): boolean {
  // Strip negated cut phrases first so "do not cut" is never mistaken for a positive cut instruction
  let stripped = text;
  for (const pattern of NON_CUT_PATTERNS) {
    stripped = stripped.replace(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`), ' ');
  }
  return EXPLICIT_CUT_PATTERNS.some((pattern) => pattern.test(stripped));
}

export function extractRelativePickupQuote(text: string): string {
  for (const pattern of RELATIVE_PICKUP_PATTERNS) {
    const match = text.match(pattern);
    if (match?.[0]) {
      return clamp(match[0], 80);
    }
  }
  return '';
}

export function isExplicitUnambiguousPickup(
  isoCandidate: string,
  sourceText: string
): boolean {
  const trimmed = isoCandidate.trim();
  if (!trimmed) return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) return false;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return false;

  // Require an explicit calendar date AND explicit clock time in the customer instruction.
  // Purely relative mentions like "tomorrow evening" or "Friday" MUST be reviewed manually.
  const hasCalendarDate = EXPLICIT_CALENDAR_DATE_PATTERN.test(sourceText);
  const hasClockTime = EXPLICIT_CLOCK_TIME_PATTERN.test(sourceText);
  return hasCalendarDate && hasClockTime;
}

function parseJsonObjectLoose(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== 'string') return {};
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Attempt to locate outermost JSON object if model wrapped prose around JSON
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return {};
      }
    }
  }
  return {};
}

function uniqueStringList(values: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    const cleaned = clamp(item, maxLen);
    if (cleaned && !seen.has(cleaned.toLowerCase()) && out.length < maxItems) {
      seen.add(cleaned.toLowerCase());
      out.push(cleaned);
    }
  }
  return out;
}

function normalizeUnitValue(rawUnit: string): string {
  const lower = rawUnit.trim().toLowerCase();
  if (!lower) return '';
  if (lower === 'in' || lower === 'in.' || lower === 'inch' || lower === 'inches' || lower === '"') {
    return 'inch';
  }
  if (lower === 'cm' || lower === 'cms' || lower === 'centimeter' || lower === 'centimeters' || lower === 'centimetre' || lower === 'centimetres') {
    return 'cm';
  }
  if (lower === 'mm' || lower === 'millimeter' || lower === 'millimeters' || lower === 'millimetre' || lower === 'millimetres') {
    return 'mm';
  }
  if (lower === 'finger' || lower === 'fingers') {
    return 'fingers';
  }
  return clamp(rawUnit, 32);
}

function preserveExactFraction(measurement: string, combinedSource: string): string {
  const cleanMeasurement = clamp(measurement, 60);

  // If the transcript explicitly states a fraction like 1/4, 3/4, 1/2, or "quarter",
  // ensure the model did not round it (e.g., turning 1/4 into 0.3 or 1/2 into 1).
  const explicitFraction = combinedSource.match(/\b(\d+\s+\d+\/\d+|\d+\/\d+)\b/);
  if (explicitFraction?.[1]) {
    const fractionStr = explicitFraction[1].replace(/\s+/g, ' ');
    if (!cleanMeasurement) return fractionStr;
    if (
      (fractionStr === '1/4' && /^(0?\.25|0?\.3|quarter)$/i.test(cleanMeasurement)) ||
      (fractionStr === '1/2' && /^(0?\.5|half)$/i.test(cleanMeasurement)) ||
      (fractionStr === '3/4' && /^(0?\.75|0?\.8|three[- ]quarters?)$/i.test(cleanMeasurement))
    ) {
      return fractionStr;
    }
  }

  if (/\bquarter(?:\s+of\s+an?)?\s+(?:inch|cm|mm)\b/i.test(combinedSource)) {
    if (!cleanMeasurement || /^(0?\.25|0?\.3)$/i.test(cleanMeasurement)) {
      return '1/4';
    }
  }

  if (/\bhalf(?:\s+an?)?\s+(?:inch|cm|mm)\b/i.test(combinedSource)) {
    if (!cleanMeasurement || /^0?\.5$/i.test(cleanMeasurement)) {
      return '1/2';
    }
  }

  return cleanMeasurement;
}

function detectMissingCriticalFields(fields: AlterationFields): string[] {
  const missing: string[] = [];
  if (!fields.garment) missing.push('garment');
  if (!fields.alteration) missing.push('alteration');
  if (!fields.measurement) missing.push('measurement');
  if (!fields.method) missing.push('method');
  return missing;
}

export function normalizeExtractedDraft(
  rawModelOutput: unknown,
  params: {
    originalTranscript: string;
    translatedText: string;
    spokenLanguageCode: string;
    ownerLanguage: SupportedLanguage;
    wasTranslated: boolean;
    timezone: string;
    capturedAt: string;
  }
): ExtractedVoiceDraft {
  const data = parseJsonObjectLoose(rawModelOutput);
  const originalTranscript = clamp(params.originalTranscript, MAX_TRANSCRIPT_CHARS);
  const translatedText = clamp(params.translatedText || originalTranscript, MAX_TRANSCRIPT_CHARS);
  const combinedSource = `${originalTranscript}\n${translatedText}`;

  const garment = clamp(data.garment, 100);
  const alteration = clamp(data.alteration, 200);
  const measurement = preserveExactFraction(clamp(data.measurement, 60), combinedSource);
  const unit = normalizeUnitValue(clamp(data.unit, 32));
  let method = clamp(data.method, 140);
  let notes = clamp(data.notes, 300);

  const preservedPhrases = uniqueStringList(data.preservedPhrases, 10, 60);
  const ambiguities = uniqueStringList(data.ambiguities, 8, 180);
  const contradictions = uniqueStringList(data.contradictions, 8, 180);

  const addPreservedPhrase = (phrase: string) => {
    const clean = clamp(phrase, 60);
    if (!clean) return;
    if (!preservedPhrases.some((p) => p.toLowerCase() === clean.toLowerCase()) && preservedPhrases.length < 10) {
      preservedPhrases.push(clean);
    }
  };

  const addUniqueMessage = (list: string[], message: string) => {
    const clean = clamp(message, 180);
    if (clean && !list.some((item) => item.toLowerCase() === clean.toLowerCase()) && list.length < 8) {
      list.push(clean);
    }
  };

  // Safety rule 1: Preserve non-cut constraints and NEVER infer a cut
  const nonCutSpoken = hasNonCutConstraint(combinedSource);
  const explicitCutSpoken = hasExplicitCutMention(combinedSource);

  if (nonCutSpoken) {
    addPreservedPhrase('do not cut');
    if (!hasNonCutConstraint(notes) && !hasNonCutConstraint(method)) {
      notes = clamp(notes ? `${notes}; Do not cut` : 'Do not cut', 300);
    }

    if (method && hasExplicitCutMention(method)) {
      addUniqueMessage(
        contradictions,
        'Instruction includes a "do not cut" constraint, but extracted method mentioned cutting. Method was cleared for your review.'
      );
      // Do not allow an inferred positive cut to prefill the method field
      if (/\bfold\b/i.test(combinedSource)) {
        method = 'Fold only, do not cut';
      } else {
        method = '';
      }
    } else if (!method && /\bfold\b/i.test(combinedSource)) {
      method = 'Fold only, do not cut';
    }
  } else if (method && hasExplicitCutMention(method) && !explicitCutSpoken) {
    // Customer never asked to cut — never silently infer a cut
    method = '';
    addUniqueMessage(
      ambiguities,
      'Cutting method was not explicitly stated by the customer. Confirm whether to fold or cut before saving.'
    );
  }

  // Safety rule 2: Pickup deadline handling — never guess relative dates/times
  const rawPickupIso = clamp(data.pickupDeadlineIso ?? data.pickupDeadline, 64);
  const rawPickupQuote = clamp(data.pickupReviewQuote, 80);
  const detectedRelativeQuote = extractRelativePickupQuote(combinedSource);
  const rawNeedsReview = data.pickupNeedsReview === true;

  let pickupDeadline = '';
  let pickupNeedsReview = false;
  let pickupReviewQuote = rawPickupQuote || detectedRelativeQuote;

  if (rawPickupIso && !rawNeedsReview && isExplicitUnambiguousPickup(rawPickupIso, combinedSource)) {
    const parsed = new Date(rawPickupIso);
    pickupDeadline = parsed.toISOString();
    pickupNeedsReview = false;
    pickupReviewQuote = '';
  } else if (rawPickupIso || rawNeedsReview || pickupReviewQuote) {
    pickupDeadline = '';
    pickupNeedsReview = true;
    if (!pickupReviewQuote && rawPickupIso) {
      pickupReviewQuote = clamp(rawPickupIso, 80);
    }
    if (pickupReviewQuote) {
      addUniqueMessage(
        ambiguities,
        `Pickup time "${pickupReviewQuote}" needs an exact date and time in shop local time (${params.timezone || 'Asia/Kolkata'}).`
      );
    }
  }

  // Optional spoken customer details — only surfaced as optional suggestions, never required
  const optionalCustomerMention: OptionalCustomerMention = {
    name: clamp(data.optionalCustomerName, 60),
    orderReference: clamp(data.optionalOrderReference, 60),
    phone: clamp(data.optionalPhone, 30),
  };

  const fields: AlterationFields = {
    garment,
    alteration,
    measurement,
    unit,
    method,
    pickupDeadline,
    preservedPhrases,
    notes,
  };

  const missingFields = detectMissingCriticalFields(fields);

  return {
    originalTranscript,
    translatedText,
    spokenLanguageCode: params.spokenLanguageCode || 'unknown',
    spokenLanguage: mapBcp47ToFirestoreLanguage(params.spokenLanguageCode, originalTranscript),
    translatedLanguage: params.ownerLanguage,
    wasTranslated:
      params.wasTranslated &&
      translatedText.toLowerCase() !== originalTranscript.toLowerCase(),
    fields,
    missingFields,
    ambiguities,
    contradictions,
    pickupNeedsReview,
    pickupReviewQuote,
    optionalCustomerMention,
    capturedAt: params.capturedAt,
  };
}

export function applyUnitToDraft(
  extractedUnit: string
): { unit: string; customUnit: string } {
  const normalized = normalizeUnitValue(extractedUnit);
  if (!normalized) return { unit: 'inch', customUnit: '' };
  if (
    normalized === 'inch' ||
    normalized === 'cm' ||
    normalized === 'mm' ||
    normalized === 'fingers'
  ) {
    return { unit: normalized, customUnit: '' };
  }
  return { unit: 'custom', customUnit: normalized };
}

export function mergeExtractionIntoDraft(
  current: FormDraftState,
  dirtyFields: ReadonlySet<MergeFieldKey>,
  extracted: ExtractedVoiceDraft,
  timezone: string = 'Asia/Kolkata'
): MergeDraftResult {
  const nextDraft: FormDraftState = {
    ...current,
    preservedPhrases: [...current.preservedPhrases],
  };
  const appliedFields: MergeFieldKey[] = [];
  const conflicts: FieldConflict[] = [];

  const extractedPickupLocal = extracted.fields.pickupDeadline
    ? formatToShopDatetimeLocal(extracted.fields.pickupDeadline, timezone)
    : '';

  const currentUnitDisplay =
    current.unit === 'custom' ? current.customUnit.trim() : current.unit;

  const candidates: Array<{
    key: MergeFieldKey;
    label: string;
    currentVal: string;
    extractedVal: string;
    apply: () => void;
  }> = [
    {
      key: 'garment',
      label: 'Garment',
      currentVal: current.garment.trim(),
      extractedVal: extracted.fields.garment.trim(),
      apply: () => {
        nextDraft.garment = extracted.fields.garment;
      },
    },
    {
      key: 'alteration',
      label: 'Alteration',
      currentVal: current.alteration.trim(),
      extractedVal: extracted.fields.alteration.trim(),
      apply: () => {
        nextDraft.alteration = extracted.fields.alteration;
      },
    },
    {
      key: 'amount',
      label: 'Amount',
      currentVal: current.amount.trim(),
      extractedVal: extracted.fields.measurement.trim(),
      apply: () => {
        nextDraft.amount = extracted.fields.measurement;
      },
    },
    {
      key: 'unit',
      label: 'Unit',
      currentVal: currentUnitDisplay,
      extractedVal: extracted.fields.unit.trim(),
      apply: () => {
        const mapped = applyUnitToDraft(extracted.fields.unit);
        nextDraft.unit = mapped.unit;
        nextDraft.customUnit = mapped.customUnit;
      },
    },
    {
      key: 'method',
      label: 'Method / finish',
      currentVal: current.method.trim(),
      extractedVal: extracted.fields.method.trim(),
      apply: () => {
        nextDraft.method = extracted.fields.method;
      },
    },
    {
      key: 'pickupDeadline',
      label: 'Pickup date and time',
      currentVal: current.pickupDeadline.trim(),
      extractedVal: extractedPickupLocal,
      apply: () => {
        nextDraft.pickupDeadline = extractedPickupLocal;
      },
    },
    {
      key: 'notes',
      label: 'Notes',
      currentVal: current.notes.trim(),
      extractedVal: extracted.fields.notes.trim(),
      apply: () => {
        nextDraft.notes = extracted.fields.notes;
      },
    },
  ];

  for (const item of candidates) {
    if (!item.extractedVal) continue;
    const isDirty = dirtyFields.has(item.key);
    const hasManualValue = item.currentVal.length > 0;

    if (!isDirty || !hasManualValue) {
      item.apply();
      appliedFields.push(item.key);
    } else if (item.currentVal.toLowerCase() !== item.extractedVal.toLowerCase()) {
      conflicts.push({
        field: item.key,
        label: item.label,
        currentValue: item.currentVal,
        extractedValue: item.extractedVal,
      });
    }
  }

  // Merge critical preserved phrases without discarding manually added phrases
  const seen = new Set(nextDraft.preservedPhrases.map((p) => p.toLowerCase()));
  for (const phrase of extracted.fields.preservedPhrases) {
    if (!seen.has(phrase.toLowerCase()) && nextDraft.preservedPhrases.length < 10) {
      seen.add(phrase.toLowerCase());
      nextDraft.preservedPhrases.push(phrase);
    }
  }

  return { nextDraft, appliedFields, conflicts };
}
