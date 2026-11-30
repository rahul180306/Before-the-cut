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
  if (typeof obj['error'] === 'string' && obj['error'].trim().length > 0) {
    return false;
  }
  if (
    typeof obj['originalTranscript'] !== 'string' ||
    typeof obj['translatedText'] !== 'string'
  ) {
    return false;
  }
  if (
    !obj['fields'] ||
    typeof obj['fields'] !== 'object' ||
    Array.isArray(obj['fields'])
  ) {
    return false;
  }
  if (
    !Array.isArray(obj['missingFields']) ||
    !Array.isArray(obj['ambiguities']) ||
    !Array.isArray(obj['contradictions'])
  ) {
    return false;
  }
  if (
    !obj['optionalCustomerMention'] ||
    typeof obj['optionalCustomerMention'] !== 'object' ||
    Array.isArray(obj['optionalCustomerMention'])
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
  return (mime.split(';')[0] ?? '').trim().toLowerCase();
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

export type OwnerLanguageChoice = 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml' | 'bn';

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

export function parseStrictJsonObject(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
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
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function parseJsonObjectLoose(raw: unknown): Record<string, unknown> {
  return parseStrictJsonObject(raw) ?? {};
}

export function cleanPreservedPhrase(raw: unknown): string {
  return clamp(raw, 60)
    .replace(/\s+/g, ' ')
    .replace(/^[.,!?;:\s"'“”]+|[.,!?;:\s"'“”]+$/g, '')
    .trim();
}

export function normalizePreservedPhraseKey(raw: string): string {
  return cleanPreservedPhrase(raw).toLowerCase();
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

const UNICODE_FRACTION_CHARS = '¼½¾⅓⅔⅛⅜⅝⅞';

const UNICODE_FRACTION_VALUES: Record<string, { numeric: number; slash: string }> = {
  '¼': { numeric: 0.25, slash: '1/4' },
  '½': { numeric: 0.5, slash: '1/2' },
  '¾': { numeric: 0.75, slash: '3/4' },
  '⅓': { numeric: 1 / 3, slash: '1/3' },
  '⅔': { numeric: 2 / 3, slash: '2/3' },
  '⅛': { numeric: 0.125, slash: '1/8' },
  '⅜': { numeric: 0.375, slash: '3/8' },
  '⅝': { numeric: 0.625, slash: '5/8' },
  '⅞': { numeric: 0.875, slash: '7/8' },
};

const SPOKEN_NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

export interface ParsedComparableMeasurement {
  numeric: number;
  unit: string;
  canonicalAmount: string;
  hadEmbeddedUnit: boolean;
}

export function parseComparableMeasurement(
  rawAmount: string,
  rawUnit?: string
): ParsedComparableMeasurement | null {
  const trimmed = rawAmount
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.,!?;:]+$/g, '')
    .trim();
  if (!trimmed) return null;

  let valuePart = trimmed;
  let embeddedUnit = '';

  const trailingQuoteUnit = valuePart.match(/^(.+?)\s*"$/);
  if (trailingQuoteUnit?.[1]) {
    valuePart = trailingQuoteUnit[1].trim();
    embeddedUnit = 'inch';
  } else {
    const trailingUnitMatch = valuePart.match(
      /^(.+?)(?:\s+of\s+an?|\s+an?|\s+)?\s*(inches|inch|in\.?|cms?|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|fingers?)$/i
    );
    if (trailingUnitMatch?.[1] && trailingUnitMatch?.[2]) {
      const candidateVal = trailingUnitMatch[1].trim();
      const candidateUnit = normalizeUnitValue(trailingUnitMatch[2]);
      if (candidateVal && candidateUnit) {
        valuePart = candidateVal;
        embeddedUnit = candidateUnit;
      }
    }
  }

  const explicitUnit = normalizeUnitValue(rawUnit || '');
  if (embeddedUnit && explicitUnit && embeddedUnit !== explicitUnit) {
    return null;
  }
  const resolvedUnit = embeddedUnit || explicitUnit;
  const hadEmbeddedUnit = Boolean(embeddedUnit);

  const normalizedVal = valuePart
    .replace(/^(?:a|an)\s+/i, '')
    .replace(/\s+of$/i, '')
    .trim();
  if (!normalizedVal) return null;

  // 1. Unicode fraction or mixed Unicode fraction (e.g., "9½", "9 ½", "¼")
  const unicodeMatch = normalizedVal.match(/^(\d*)\s*([¼½¾⅓⅔⅛⅜⅝⅞])$/);
  if (unicodeMatch) {
    const whole = unicodeMatch[1] ? Number(unicodeMatch[1]) : 0;
    const sym = unicodeMatch[2] ?? '';
    const frac = UNICODE_FRACTION_VALUES[sym];
    if (frac && Number.isFinite(whole)) {
      return {
        numeric: whole + frac.numeric,
        unit: resolvedUnit,
        canonicalAmount: `${unicodeMatch[1] || ''}${sym}`,
        hadEmbeddedUnit,
      };
    }
  }

  // 2. Mixed slash fraction (e.g., "9 1/2")
  const mixedSlash = normalizedVal.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixedSlash) {
    const whole = Number(mixedSlash[1]);
    const num = Number(mixedSlash[2]);
    const den = Number(mixedSlash[3]);
    if (Number.isFinite(whole) && Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return {
        numeric: whole + num / den,
        unit: resolvedUnit,
        canonicalAmount: `${whole} ${num}/${den}`,
        hadEmbeddedUnit,
      };
    }
  }

  // 3. Simple slash fraction (e.g., "1/4", "3/4")
  const simpleSlash = normalizedVal.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (simpleSlash) {
    const num = Number(simpleSlash[1]);
    const den = Number(simpleSlash[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return {
        numeric: num / den,
        unit: resolvedUnit,
        canonicalAmount: `${num}/${den}`,
        hadEmbeddedUnit,
      };
    }
  }

  // 4. Plain integer or decimal (e.g., "0.25", "10", ".5")
  if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalizedVal)) {
    const numeric = Number(normalizedVal);
    if (Number.isFinite(numeric)) {
      return {
        numeric,
        unit: resolvedUnit,
        canonicalAmount: normalizedVal,
        hadEmbeddedUnit,
      };
    }
  }

  // 5. Spoken English fractions and simple numbers
  const lowerVal = normalizedVal.toLowerCase();
  if (/^(?:one[- ])?quarter$/.test(lowerVal)) {
    return { numeric: 0.25, unit: resolvedUnit, canonicalAmount: '1/4', hadEmbeddedUnit };
  }
  if (/^(?:one[- ])?half$/.test(lowerVal)) {
    return { numeric: 0.5, unit: resolvedUnit, canonicalAmount: '1/2', hadEmbeddedUnit };
  }
  if (/^three[- ]quarters?$/.test(lowerVal)) {
    return { numeric: 0.75, unit: resolvedUnit, canonicalAmount: '3/4', hadEmbeddedUnit };
  }

  const spokenMixed = lowerVal.match(
    /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+and\s+(?:a\s+)?(quarter|half|three[- ]quarters?)$/
  );
  if (spokenMixed?.[1] && spokenMixed?.[2]) {
    const whole =
      SPOKEN_NUMBER_WORDS[spokenMixed[1]] ?? Number(spokenMixed[1]);
    const fracWord = spokenMixed[2];
    const fracNumeric = fracWord.startsWith('three')
      ? 0.75
      : fracWord === 'half'
        ? 0.5
        : 0.25;
    const fracSlash = fracWord.startsWith('three')
      ? '3/4'
      : fracWord === 'half'
        ? '1/2'
        : '1/4';
    if (Number.isFinite(whole)) {
      return {
        numeric: whole + fracNumeric,
        unit: resolvedUnit,
        canonicalAmount: `${whole} ${fracSlash}`,
        hadEmbeddedUnit,
      };
    }
  }

  if (lowerVal in SPOKEN_NUMBER_WORDS) {
    const num = SPOKEN_NUMBER_WORDS[lowerVal];
    return { numeric: num, unit: resolvedUnit, canonicalAmount: String(num), hadEmbeddedUnit };
  }

  return null;
}

/**
 * Compares two measurement + unit pairs for mathematical equivalence.
 * Never equates different units (e.g., "1/4 cm" !== "1/4 inch").
 */
export function areMeasurementsEquivalent(
  amountA: string,
  unitA: string,
  amountB: string,
  unitB: string
): boolean {
  const parsedA = parseComparableMeasurement(amountA, unitA);
  const parsedB = parseComparableMeasurement(amountB, unitB);
  if (parsedA && parsedB) {
    if (parsedA.unit !== parsedB.unit) {
      return false;
    }
    return Math.abs(parsedA.numeric - parsedB.numeric) < 1e-6;
  }
  return (
    normalizeComparableToken(amountA) === normalizeComparableToken(amountB) &&
    normalizeUnitValue(unitA) === normalizeUnitValue(unitB)
  );
}

function preserveExactFraction(measurement: string, combinedSource: string): string {
  const cleanMeasurement = clamp(measurement, 60);

  // Preserve Unicode vulgar fractions spoken or typed verbatim (e.g., "9½", "9 ½", "1¼", "¾")
  const unicodeFraction = combinedSource.match(
    new RegExp(`(?:^|[^\\d])(\\d+\\s*[${UNICODE_FRACTION_CHARS}]|[${UNICODE_FRACTION_CHARS}])(?=$|\\s|["'.,;:-]|inch|in\\b|cm|mm|finger)`, 'i')
  );
  if (unicodeFraction?.[1]) {
    const rawUnicode = unicodeFraction[1].replace(/\s+/g, '');
    if (!cleanMeasurement) return rawUnicode;
    const unicodeNumericMap: Record<string, number> = {
      '¼': 0.25,
      '½': 0.5,
      '¾': 0.75,
      '⅓': 1 / 3,
      '⅔': 2 / 3,
      '⅛': 0.125,
      '⅜': 0.375,
      '⅝': 0.625,
      '⅞': 0.875,
    };
    const matchParts = rawUnicode.match(/^(\d*)([¼½¾⅓⅔⅛⅜⅝⅞])$/);
    if (matchParts) {
      const whole = matchParts[1] ? Number(matchParts[1]) : 0;
      const symbol = matchParts[2] ?? '';
      const expected = whole + (unicodeNumericMap[symbol] ?? 0);
      const parsedClean = Number(cleanMeasurement.replace(/\s+/g, ''));
      if (Number.isFinite(parsedClean) && Math.abs(parsedClean - expected) < 0.06) {
        return rawUnicode;
      }
      const slashVariant =
        matchParts[2] === '½'
          ? `${whole ? `${whole} ` : ''}1/2`
          : matchParts[2] === '¼'
            ? `${whole ? `${whole} ` : ''}1/4`
            : matchParts[2] === '¾'
              ? `${whole ? `${whole} ` : ''}3/4`
              : '';
      if (slashVariant && cleanMeasurement.replace(/\s+/g, ' ') === slashVariant) {
        return rawUnicode;
      }
    }
  }

  // If the transcript explicitly states a fraction like 1/4, 3/4, 1/2, 9 1/2, or "quarter",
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

  if (/\bquarter(?:\s+of\s+an?)?\s+(?:inch|inches|cm|mm)\b/i.test(combinedSource)) {
    if (
      !cleanMeasurement ||
      /^(?:0?\.25|0?\.3|(?:a\s+|one[- ])?quarter(?:\s+(?:of\s+an?\s+)?(?:inch|inches|cm|mm))?)$/i.test(
        cleanMeasurement
      )
    ) {
      return '1/4';
    }
  }

  if (/\bhalf(?:\s+an?)?\s+(?:inch|inches|cm|mm)\b/i.test(combinedSource)) {
    if (
      !cleanMeasurement ||
      /^(?:0?\.5|(?:a\s+|one[- ])?half(?:\s+(?:an?\s+)?(?:inch|inches|cm|mm))?)$/i.test(
        cleanMeasurement
      )
    ) {
      return '1/2';
    }
  }

  if (/\bthree[- ]quarters?(?:\s+of\s+an?)?\s+(?:inch|inches|cm|mm)\b/i.test(combinedSource)) {
    if (
      !cleanMeasurement ||
      /^(?:0?\.75|0?\.8|three[- ]quarters?(?:\s+(?:of\s+an?\s+)?(?:inch|inches|cm|mm))?)$/i.test(
        cleanMeasurement
      )
    ) {
      return '3/4';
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

  let garment = clamp(data['garment'], 100);
  let alteration = clamp(data['alteration'], 200);
  const rawMeasurement = clamp(data['measurement'], 60);
  let measurement = preserveExactFraction(rawMeasurement, combinedSource);
  let unit = normalizeUnitValue(clamp(data['unit'], 32));
  let method = clamp(data['method'], 140);
  let notes = clamp(data['notes'], 300);

  // Separate embedded units or spoken fraction words from measurement (e.g. "quarter inch" -> "1/4" + "inch")
  const parsedRawMeasurement = rawMeasurement
    ? parseComparableMeasurement(rawMeasurement, '')
    : null;
  if (!unit && parsedRawMeasurement?.hadEmbeddedUnit) {
    unit = parsedRawMeasurement.unit;
  }
  if (measurement) {
    const parsedMeasurement = parseComparableMeasurement(measurement, '');
    if (parsedMeasurement) {
      if (parsedMeasurement.hadEmbeddedUnit) {
        if (!unit) {
          unit = parsedMeasurement.unit;
        }
        if (parsedMeasurement.unit === unit) {
          measurement = parsedMeasurement.canonicalAmount;
        }
      } else if (/^(?:(?:a|an|one)[- ]?)?(?:quarter|half|three[- ]quarters?)$/i.test(measurement)) {
        measurement = parsedMeasurement.canonicalAmount;
      }
    }
  }

  const preservedPhrases: string[] = [];
  const ambiguities = uniqueStringList(data['ambiguities'], 8, 180);
  const contradictions = uniqueStringList(data['contradictions'], 8, 180);

  const addPreservedPhrase = (phrase: string) => {
    const clean = cleanPreservedPhrase(phrase);
    if (!clean) return;
    const key = normalizePreservedPhraseKey(clean);
    if (
      !preservedPhrases.some((p) => normalizePreservedPhraseKey(p) === key) &&
      preservedPhrases.length < 10
    ) {
      preservedPhrases.push(clean);
    }
  };

  if (Array.isArray(data['preservedPhrases'])) {
    for (const item of data['preservedPhrases']) {
      if (typeof item === 'string') {
        addPreservedPhrase(item);
      }
    }
  }

  const addUniqueMessage = (list: string[], message: string) => {
    const clean = clamp(message, 180);
    if (clean && !list.some((item) => item.toLowerCase() === clean.toLowerCase()) && list.length < 8) {
      list.push(clean);
    }
  };

  const appendNoteIfMissing = (addition: string) => {
    const cleanAdd = clamp(addition, 120);
    if (!cleanAdd) return;
    if (!notes.toLowerCase().includes(cleanAdd.toLowerCase())) {
      notes = clamp(notes ? `${notes}; ${cleanAdd}` : cleanAdd, 300);
    }
  };

  // Safety rule 0a: Reject vague placeholder garments ("new garment", "this garment", "this cloth", etc.)
  if (isUnspecifiedGarmentValue(garment)) {
    garment = '';
  }

  // Safety rule 0b: Distinguish source material from finished garment (e.g. "silk saree into a blouse" vs "Use this silk saree to make a new garment. Keep the gold border.")
  const sourceIntoGarmentMatch = combinedSource.match(
    /\b(?:use\s+(?:this\s+)?|turn\s+(?:this\s+)?|make\s+(?:this\s+)?|from\s+(?:this\s+)?)?([a-z][a-z\s-]{1,28}?\b(?:saree|sari|fabric|cloth|material))\s+(?:into|to\s+(?:make|stitch)\s+(?:a|an)?)\s*(?:a\s+|an\s+)?([a-z][a-z\s-]{1,28}?)(?=[.,;!\n]|$|\s+(?:and|with|but|keep|please|for|by)\b)/i
  );
  if (sourceIntoGarmentMatch?.[1] && sourceIntoGarmentMatch?.[2]) {
    const sourceMaterial = sourceIntoGarmentMatch[1].replace(/\s+/g, ' ').trim();
    const finishedTarget = sourceIntoGarmentMatch[2].replace(/\s+/g, ' ').trim();
    // Always retain the source material phrase and note, even when the finished garment is not yet named
    addPreservedPhrase(sourceMaterial);
    appendNoteIfMissing(`Source material: ${sourceMaterial}`);

    if (finishedTarget && !isUnspecifiedGarmentValue(finishedTarget)) {
      if (!garment || garment.toLowerCase() === sourceMaterial.toLowerCase()) {
        garment = capitalizeFirst(finishedTarget);
      }
      if (!alteration || isGenericPlaceholderAlteration(alteration)) {
        alteration = clamp(`Stitch ${finishedTarget.toLowerCase()} from ${sourceMaterial.toLowerCase()}`, 200);
      }
    } else {
      if (garment && (isUnspecifiedGarmentValue(garment) || garment.toLowerCase().includes(sourceMaterial.toLowerCase()))) {
        garment = '';
      }
      if (isGenericPlaceholderAlteration(alteration)) {
        alteration = '';
      }
    }
  } else {
    // Source-material-only statement ("Use this silk saree; keep the gold border") without a finished garment named
    const sourceOnlyMatch = combinedSource.match(
      /\buse\s+(?:this\s+)?([a-z][a-z\s-]{1,28}?\b(?:saree|sari|fabric|cloth|material))\b/i
    );
    if (sourceOnlyMatch?.[1]) {
      const sourceMaterial = sourceOnlyMatch[1].replace(/\s+/g, ' ').trim();
      addPreservedPhrase(sourceMaterial);
      appendNoteIfMissing(`Source material: ${sourceMaterial}`);
      const hasFinishedGarmentKeyword =
        /\b(blouse|kurta|kurti|salwar|kameez|churidar|lehenga|skirt|dress|shirt|pant|pants|trouser|trousers|gown|frock|top|jacket|vest|petticoat|dupatta)\b/i.test(
          combinedSource
        );
      if (
        !hasFinishedGarmentKeyword &&
        garment &&
        garment.toLowerCase().includes(sourceMaterial.toLowerCase())
      ) {
        garment = '';
      }
    }
  }

  // Safety rule 0a-2: Do not accept a placeholder alteration like "Stitch new garment from silk saree" when garment is unknown
  if (!garment && isGenericPlaceholderAlteration(alteration)) {
    alteration = '';
  }

  // Safety rule 0c: Handle ambiguous relative-vs-final length ("40 cm short") while retaining clear width ("30 cm width")
  const clearWidthMatch = combinedSource.match(
    new RegExp(
      `\\b(\\d+\\s*[${UNICODE_FRACTION_CHARS}]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)\\s*(cm|cms|inch|inches|in\\.?|mm|fingers?)\\s+(width|wide)\\b`,
      'i'
    )
  );
  if (clearWidthMatch?.[1] && clearWidthMatch?.[2]) {
    const widthVal = clearWidthMatch[1].replace(/\s+/g, ' ').trim();
    const widthUnit = normalizeUnitValue(clearWidthMatch[2]) || clearWidthMatch[2].trim();
    const widthLabel = `${widthVal} ${widthUnit} width`;
    addPreservedPhrase(widthLabel);
    appendNoteIfMissing(widthLabel);
  }

  const ambiguousShortMatch = combinedSource.match(
    new RegExp(
      `\\b(\\d+\\s*[${UNICODE_FRACTION_CHARS}]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)\\s*(cm|cms|inch|inches|in\\.?|mm)\\s+short\\b`,
      'i'
    )
  );
  if (ambiguousShortMatch?.[1] && ambiguousShortMatch?.[2]) {
    const shortVal = ambiguousShortMatch[1].replace(/\s+/g, ' ').trim();
    const shortUnit = normalizeUnitValue(ambiguousShortMatch[2]) || ambiguousShortMatch[2].trim();
    addUniqueMessage(
      ambiguities,
      `"${shortVal} ${shortUnit} short" is ambiguous — confirm whether the finished length should be ${shortVal} ${shortUnit} or shortened by ${shortVal} ${shortUnit}.`
    );
    // Do not treat the unclarified ambiguous "40 cm short" value as a confirmed measurement
    if (
      measurement &&
      measurement.replace(/\s+/g, '').toLowerCase() === shortVal.replace(/\s+/g, '').toLowerCase() &&
      (!unit || unit === shortUnit)
    ) {
      measurement = '';
      unit = '';
    }
  }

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

  // Safety rule 1b: Preserve explicit garment detail preservation phrases (e.g., "keep the gold border")
  const keepDetailMatch = combinedSource.match(
    /\b(keep(?:\s+the)?\s+[a-z0-9\s-]{2,36}?(?:border|zari|embroidery|lace|piping|pleats?|collar|lining|work|design|pattern)(?:\s+intact)?)\b/i
  );
  if (keepDetailMatch?.[1]) {
    addPreservedPhrase(keepDetailMatch[1].replace(/\s+/g, ' ').trim());
  }

  // Safety rule 2: Pickup deadline handling — never guess relative dates/times
  const rawPickupIso = clamp(data['pickupDeadlineIso'] ?? data['pickupDeadline'], 64);
  const rawPickupQuote = clamp(data['pickupReviewQuote'], 80);
  const detectedRelativeQuote = extractRelativePickupQuote(combinedSource);
  const rawNeedsReview = data['pickupNeedsReview'] === true;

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
    name: clamp(data['optionalCustomerName'], 60),
    orderReference: clamp(data['optionalOrderReference'], 60),
    phone: clamp(data['optionalPhone'], 30),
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
      extractedVal: isUnspecifiedGarmentValue(extracted.fields.garment)
        ? ''
        : extracted.fields.garment.trim(),
      apply: () => {
        nextDraft.garment = extracted.fields.garment.trim();
      },
    },
    {
      key: 'alteration',
      label: 'Alteration',
      currentVal: current.alteration.trim(),
      extractedVal:
        isUnspecifiedGarmentValue(extracted.fields.garment) &&
        isGenericPlaceholderAlteration(extracted.fields.alteration)
          ? ''
          : extracted.fields.alteration.trim(),
      apply: () => {
        nextDraft.alteration = extracted.fields.alteration.trim();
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
    const isPlaceholderGarment =
      item.key === 'garment' && hasManualValue && isUnspecifiedGarmentValue(item.currentVal);

    if (!isDirty || !hasManualValue || isPlaceholderGarment) {
      item.apply();
      appliedFields.push(item.key);
    } else {
      const isEquivalent =
        item.key === 'amount'
          ? (() => {
              const extractedUnit = extracted.fields.unit.trim();
              const parsedExtracted = parseComparableMeasurement(item.extractedVal, extractedUnit);
              const effectiveExtractedUnit =
                extractedUnit || parsedExtracted?.hadEmbeddedUnit
                  ? extractedUnit
                  : currentUnitDisplay;
              return areMeasurementsEquivalent(
                item.currentVal,
                currentUnitDisplay,
                item.extractedVal,
                effectiveExtractedUnit
              );
            })()
          : item.key === 'unit'
            ? normalizeUnitValue(item.currentVal) === normalizeUnitValue(item.extractedVal)
            : item.currentVal.toLowerCase() === item.extractedVal.toLowerCase();

      if (!isEquivalent) {
        conflicts.push({
          field: item.key,
          label: item.label,
          currentValue: item.currentVal,
          extractedValue: item.extractedVal,
        });
      }
    }
  }

  // Merge critical preserved phrases without discarding manually added phrases
  const seen = new Set(nextDraft.preservedPhrases.map((p) => normalizePreservedPhraseKey(p)));
  for (const phrase of extracted.fields.preservedPhrases) {
    const clean = cleanPreservedPhrase(phrase);
    const key = normalizePreservedPhraseKey(clean);
    if (clean && !seen.has(key) && nextDraft.preservedPhrases.length < 10) {
      seen.add(key);
      nextDraft.preservedPhrases.push(clean);
    }
  }

  return { nextDraft, appliedFields, conflicts };
}

// ---------------------------------------------------------------------------
// Multi-turn voice intake, full-turn recalculation, and conflict attribution
// ---------------------------------------------------------------------------

export type DraftTurnSpeaker = 'customer' | 'owner';

export interface TurnFieldSnapshot {
  garment: string;
  alteration: string;
  measurement: string;
  unit: string;
  method: string;
  pickupDeadline: string;
  notes: string;
  preservedPhrases: string[];
}

export interface DraftConversationTurn {
  id: string;
  speaker: DraftTurnSpeaker;
  spokenLanguageCode: string;
  originalText: string;
  translatedText: string;
  wasTranslated: boolean;
  capturedAt: string;
  translationPending?: boolean;
  translationError?: string | null;
  extractedSnapshot: TurnFieldSnapshot | null;
  answeredField?: IntakeQuestionTarget;
}

export interface CombinedTurnsTranscript {
  text: string;
  length: number;
  exceedsLimit: boolean;
  maxChars: number;
}

export interface CriticalConflictOption {
  id: string;
  value: string;
  displayValue: string;
  sourceLabel: string;
  sourceQuote: string;
  unitValue?: string;
}

export interface CriticalConflict {
  id: string;
  field: MergeFieldKey | 'instruction';
  label: string;
  kind: 'turn-conflict' | 'manual-conflict' | 'contradiction';
  summary: string;
  options: CriticalConflictOption[];
}

export function formatSpeakerLabel(speaker: DraftTurnSpeaker): string {
  return speaker === 'owner' ? 'Tailor' : 'Customer';
}

export function createTurnSnapshotFromDraft(draft: ExtractedVoiceDraft): TurnFieldSnapshot {
  return {
    garment: draft.fields.garment.trim(),
    alteration: draft.fields.alteration.trim(),
    measurement: draft.fields.measurement.trim(),
    unit: draft.fields.unit.trim(),
    method: draft.fields.method.trim(),
    pickupDeadline: draft.fields.pickupDeadline.trim(),
    notes: draft.fields.notes.trim(),
    preservedPhrases: [...draft.fields.preservedPhrases],
  };
}

/**
 * Formats all active turns into one conversation transcript WITHOUT silent truncation.
 * Callers must check `exceedsLimit` before forwarding to `/api/voice/extract`.
 */
function formatAnsweredFieldTag(field: IntakeQuestionTarget | undefined): string {
  switch (field) {
    case 'garment':
      return 'Garment';
    case 'alteration':
      return 'Alteration';
    case 'amount':
      return 'Amount';
    case 'method':
      return 'Method';
    default:
      return '';
  }
}

export function buildCombinedTurnsTranscript(
  turns: readonly DraftConversationTurn[]
): CombinedTurnsTranscript {
  const lines = turns
    .map((turn, index) => {
      const workingText = (turn.translatedText || turn.originalText).trim();
      if (!workingText) return '';
      const fieldTag = formatAnsweredFieldTag(turn.answeredField);
      const speakerTag = fieldTag
        ? `${formatSpeakerLabel(turn.speaker)} · ${fieldTag}`
        : formatSpeakerLabel(turn.speaker);
      return `Turn ${index + 1} (${speakerTag}): ${workingText}`;
    })
    .filter(Boolean);

  const text = lines.join('\n');
  return {
    text,
    length: text.length,
    exceedsLimit: text.length > MAX_TRANSCRIPT_CHARS,
    maxChars: MAX_TRANSCRIPT_CHARS,
  };
}

function normalizeComparableToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeMeasurementKey(amount: string, unit: string): string {
  const parsed = parseComparableMeasurement(amount, unit);
  if (parsed) {
    return `${parsed.numeric}::${parsed.unit}`;
  }
  const cleanAmount = amount
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(\d)\s+([¼½¾⅓⅔⅛⅜⅝⅞])/g, '$1$2');
  const cleanUnit = normalizeUnitValue(unit) || '';
  return `${cleanAmount}::${cleanUnit}`;
}

function extractFallbackMeasurementFromText(
  text: string
): { measurement: string; unit: string } | null {
  const clean = text.trim();
  if (!clean) return null;
  const match = clean.match(
    new RegExp(
      `(?:^|[^\\d])(\\d+\\s*[${UNICODE_FRACTION_CHARS}]|[${UNICODE_FRACTION_CHARS}]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)\\s*(inches|inch|in\\.?|cms?|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|fingers?)\\b`,
      'i'
    )
  );
  if (!match?.[1]) return null;
  const measurement = match[1].replace(/\s+/g, ' ').replace(/(\d)\s+([¼½¾⅓⅔⅛⅜⅝⅞])/g, '$1$2').trim();
  const unit = normalizeUnitValue(match[2] || '');
  return measurement ? { measurement, unit } : null;
}

function formatMeasurementDisplay(measurement: string, unit: string): string {
  const m = measurement.trim();
  const u = normalizeUnitValue(unit) || unit.trim();
  if (!m) return '';
  return u ? `${m} ${u}` : m;
}

/**
 * Recalculates AI-suggested fields cleanly from the latest full-turn extraction
 * while preserving all manually edited (`dirtyFields`) fields.
 *
 * Unlike incremental merging, any non-dirty field absent from `extracted` (or when
 * `extracted === null` after deleting all turns) is reset to empty/default so a
 * deleted turn can never leave stale measurements or instructions behind.
 */
export function recalculateDraftFromExtraction(
  current: FormDraftState,
  dirtyFields: ReadonlySet<MergeFieldKey>,
  extracted: ExtractedVoiceDraft | null,
  options: {
    timezone?: string;
    turns?: readonly DraftConversationTurn[];
    manualPreservedPhrases?: ReadonlySet<string>;
    removedPreservedPhrases?: ReadonlySet<string>;
  } = {}
): {
  nextDraft: FormDraftState;
  appliedFields: MergeFieldKey[];
  manualConflicts: FieldConflict[];
} {
  const timezone = options.timezone || 'Asia/Kolkata';
  const activeTurns = options.turns ?? [];
  const manualPhrases = options.manualPreservedPhrases ?? new Set<string>();
  const removedPhrases = options.removedPreservedPhrases ?? new Set<string>();

  const nextDraft: FormDraftState = {
    ...current,
    preservedPhrases: [],
  };
  const appliedFields: MergeFieldKey[] = [];
  const manualConflicts: FieldConflict[] = [];

  const extractedPickupLocal = extracted?.fields.pickupDeadline
    ? formatToShopDatetimeLocal(extracted.fields.pickupDeadline, timezone)
    : '';

  const currentUnitDisplay =
    current.unit === 'custom' ? current.customUnit.trim() : current.unit;

  const sanitizedExtractedGarment = isUnspecifiedGarmentValue(extracted?.fields.garment || '')
    ? ''
    : extracted?.fields.garment.trim() || '';
  const sanitizedExtractedAlteration =
    !sanitizedExtractedGarment &&
    isGenericPlaceholderAlteration(extracted?.fields.alteration || '')
      ? ''
      : extracted?.fields.alteration.trim() || '';

  const fieldDefs: Array<{
    key: MergeFieldKey;
    label: string;
    currentVal: string;
    extractedVal: string;
    applyExtracted: () => void;
    clearNonDirty: () => void;
  }> = [
    {
      key: 'garment',
      label: 'Garment',
      currentVal: current.garment.trim(),
      extractedVal: sanitizedExtractedGarment,
      applyExtracted: () => {
        nextDraft.garment = sanitizedExtractedGarment;
      },
      clearNonDirty: () => {
        nextDraft.garment = '';
      },
    },
    {
      key: 'alteration',
      label: 'Alteration',
      currentVal: current.alteration.trim(),
      extractedVal: sanitizedExtractedAlteration,
      applyExtracted: () => {
        nextDraft.alteration = sanitizedExtractedAlteration;
      },
      clearNonDirty: () => {
        nextDraft.alteration = '';
      },
    },
    {
      key: 'amount',
      label: 'Amount',
      currentVal: current.amount.trim(),
      extractedVal: extracted?.fields.measurement.trim() || '',
      applyExtracted: () => {
        nextDraft.amount = extracted?.fields.measurement.trim() || '';
      },
      clearNonDirty: () => {
        nextDraft.amount = '';
      },
    },
    {
      key: 'unit',
      label: 'Unit',
      currentVal: currentUnitDisplay,
      extractedVal: extracted?.fields.unit.trim() || '',
      applyExtracted: () => {
        const mapped = applyUnitToDraft(extracted?.fields.unit.trim() || '');
        nextDraft.unit = mapped.unit;
        nextDraft.customUnit = mapped.customUnit;
      },
      clearNonDirty: () => {
        nextDraft.unit = 'inch';
        nextDraft.customUnit = '';
      },
    },
    {
      key: 'method',
      label: 'Method / finish',
      currentVal: current.method.trim(),
      extractedVal: extracted?.fields.method.trim() || '',
      applyExtracted: () => {
        nextDraft.method = extracted?.fields.method.trim() || '';
      },
      clearNonDirty: () => {
        nextDraft.method = '';
      },
    },
    {
      key: 'pickupDeadline',
      label: 'Pickup date and time',
      currentVal: current.pickupDeadline.trim(),
      extractedVal: extractedPickupLocal,
      applyExtracted: () => {
        nextDraft.pickupDeadline = extractedPickupLocal;
      },
      clearNonDirty: () => {
        nextDraft.pickupDeadline = '';
      },
    },
    {
      key: 'notes',
      label: 'Notes',
      currentVal: current.notes.trim(),
      extractedVal: extracted?.fields.notes.trim() || '',
      applyExtracted: () => {
        nextDraft.notes = extracted?.fields.notes.trim() || '';
      },
      clearNonDirty: () => {
        nextDraft.notes = '';
      },
    },
  ];

  for (const def of fieldDefs) {
    const isDirty = dirtyFields.has(def.key);
    const isPlaceholderGarment =
      def.key === 'garment' && Boolean(def.currentVal) && isUnspecifiedGarmentValue(def.currentVal);
    const isPlaceholderAlteration =
      def.key === 'alteration' &&
      Boolean(def.currentVal) &&
      isGenericPlaceholderAlteration(def.currentVal);

    if (!isDirty || isPlaceholderGarment || isPlaceholderAlteration) {
      if (def.extractedVal) {
        def.applyExtracted();
        appliedFields.push(def.key);
      } else if (!isDirty) {
        def.clearNonDirty();
      }
      continue;
    }

    // Dirty field: always preserve manual value; flag conflict only if extraction suggests a meaningfully different non-empty value
    if (def.extractedVal && def.currentVal) {
      const isEquivalent =
        def.key === 'amount'
          ? (() => {
              const extractedUnit = extracted?.fields.unit.trim() || '';
              const parsedExtracted = parseComparableMeasurement(def.extractedVal, extractedUnit);
              const effectiveExtractedUnit =
                extractedUnit || parsedExtracted?.hadEmbeddedUnit
                  ? extractedUnit
                  : currentUnitDisplay;
              return areMeasurementsEquivalent(
                def.currentVal,
                currentUnitDisplay,
                def.extractedVal,
                effectiveExtractedUnit
              );
            })()
          : def.key === 'unit'
            ? normalizeUnitValue(def.currentVal) === normalizeUnitValue(def.extractedVal)
            : normalizeComparableToken(def.currentVal) === normalizeComparableToken(def.extractedVal);

      if (!isEquivalent) {
        manualConflicts.push({
          field: def.key,
          label: def.label,
          currentValue: def.currentVal,
          extractedValue: def.extractedVal,
        });
      }
    }
  }

  // Retain active targeted follow-up answers for non-dirty fields if the extractor omitted them,
  // without treating them as manual edits (so deleting that turn still clears the field cleanly).
  if (activeTurns.length > 0) {
    const extractedUnitTrimmed = extracted?.fields.unit.trim() || '';
    for (const turn of activeTurns) {
      if (!turn.answeredField || turn.answeredField === 'conflict') continue;
      const turnText = (turn.translatedText || turn.originalText).trim();
      if (!turnText) continue;
      const replay = applyTargetedAnswerToDraft(nextDraft, turn.answeredField, turnText);
      let replayedAmount = false;
      for (const field of replay.updatedFields) {
        if (dirtyFields.has(field)) continue;
        if (field === 'garment' && !nextDraft.garment.trim() && replay.nextDraft.garment.trim()) {
          nextDraft.garment = replay.nextDraft.garment;
          appliedFields.push('garment');
        } else if (
          field === 'alteration' &&
          !nextDraft.alteration.trim() &&
          replay.nextDraft.alteration.trim()
        ) {
          nextDraft.alteration = replay.nextDraft.alteration;
          appliedFields.push('alteration');
        } else if (field === 'amount' && !nextDraft.amount.trim() && replay.nextDraft.amount.trim()) {
          nextDraft.amount = replay.nextDraft.amount;
          appliedFields.push('amount');
          replayedAmount = true;
        } else if (field === 'unit' && replayedAmount && !extractedUnitTrimmed) {
          nextDraft.unit = replay.nextDraft.unit;
          nextDraft.customUnit = replay.nextDraft.customUnit;
          appliedFields.push('unit');
        } else if (field === 'method' && !nextDraft.method.trim() && replay.nextDraft.method.trim()) {
          nextDraft.method = replay.nextDraft.method;
          appliedFields.push('method');
        }
      }
    }
  }

  // Rebuild preserved phrases cleanly from active extraction + active turns + manual phrases (never stale deleted turns)
  const normalizedRemovedPhrases = new Set<string>();
  for (const phrase of removedPhrases) {
    const key = normalizePreservedPhraseKey(phrase);
    if (key) normalizedRemovedPhrases.add(key);
    normalizedRemovedPhrases.add(phrase.trim().toLowerCase());
  }

  const seenPhrases = new Set<string>();
  const addPhrase = (raw: string) => {
    const clean = cleanPreservedPhrase(raw);
    if (!clean) return;
    const key = normalizePreservedPhraseKey(clean);
    if (normalizedRemovedPhrases.has(key) || seenPhrases.has(key)) return;
    if (nextDraft.preservedPhrases.length < 10) {
      seenPhrases.add(key);
      nextDraft.preservedPhrases.push(clean);
    }
  };

  for (const phrase of extracted?.fields.preservedPhrases ?? []) {
    addPhrase(phrase);
  }
  for (const turn of activeTurns) {
    for (const phrase of turn.extractedSnapshot?.preservedPhrases ?? []) {
      addPhrase(phrase);
    }
  }
  for (const phrase of manualPhrases) {
    addPhrase(phrase);
  }

  return { nextDraft, appliedFields, manualConflicts };
}

/**
 * Detects critical conflicts across active turns, manual edits, and server contradictions,
 * attaching explicit source-turn labels and quotes to every competing value.
 */
export function detectCriticalConflicts(params: {
  turns: readonly DraftConversationTurn[];
  extracted: ExtractedVoiceDraft | null;
  manualConflicts: readonly FieldConflict[];
  resolvedConflictIds?: ReadonlySet<string>;
}): CriticalConflict[] {
  const { turns, extracted, manualConflicts, resolvedConflictIds = new Set<string>() } = params;
  const conflicts: CriticalConflict[] = [];

  // 1. Cross-turn measurement conflicts (e.g., Turn 2 "10 inches" vs Turn 3 "9½ inches")
  type MentionEntry = {
    value: string;
    unitValue: string;
    displayValue: string;
    key: string;
    turnId: string;
    sourceLabel: string;
    sourceQuote: string;
  };

  const measurementMentions: MentionEntry[] = [];
  turns.forEach((turn, idx) => {
    const workingText = (turn.translatedText || turn.originalText).trim();
    const snapMeasurement = turn.extractedSnapshot?.measurement?.trim() || '';
    const snapUnit = turn.extractedSnapshot?.unit?.trim() || '';
    const fallback = !snapMeasurement ? extractFallbackMeasurementFromText(workingText) : null;
    const measurement = snapMeasurement || fallback?.measurement || '';
    const unit = snapUnit || fallback?.unit || '';
    if (!measurement) return;

    const key = normalizeMeasurementKey(measurement, unit);
    const displayValue = formatMeasurementDisplay(measurement, unit);
    measurementMentions.push({
      value: measurement,
      unitValue: unit,
      displayValue,
      key,
      turnId: turn.id,
      sourceLabel: `Turn ${idx + 1} · ${formatSpeakerLabel(turn.speaker)}`,
      sourceQuote: clamp(workingText, 120),
    });
  });

  // Deduplicate by normalized key keeping the latest mention per distinct measurement value
  const distinctMeasurements: MentionEntry[] = [];
  for (const entry of measurementMentions) {
    const existingIdx = distinctMeasurements.findIndex((item) => item.key === entry.key);
    if (existingIdx >= 0) {
      distinctMeasurements[existingIdx] = entry;
    } else {
      distinctMeasurements.push(entry);
    }
  }

  if (distinctMeasurements.length >= 2) {
    const id = `turn-conflict:amount:${distinctMeasurements
      .map((m) => `${m.turnId}=${m.key}`)
      .join('|')}`;
    if (!resolvedConflictIds.has(id)) {
      conflicts.push({
        id,
        field: 'amount',
        label: 'Measurement conflict',
        kind: 'turn-conflict',
        summary: 'Multiple measurements were spoken across turns. Confirm the exact measurement before saving.',
        options: distinctMeasurements.map((m, i) => ({
          id: `${id}:opt-${i}`,
          value: m.value,
          unitValue: m.unitValue,
          displayValue: m.displayValue,
          sourceLabel: m.sourceLabel,
          sourceQuote: m.sourceQuote,
        })),
      });
    }
  }

  // 2. Cross-turn method, alteration, and garment conflicts from per-turn snapshots
  const singleTextFields: Array<{
    field: 'method' | 'alteration' | 'garment';
    label: string;
    summary: string;
    pick: (snap: TurnFieldSnapshot) => string;
  }> = [
    {
      field: 'method',
      label: 'Method / finish conflict',
      summary: 'Different finishing methods were mentioned across turns. Choose the approved method before cutting.',
      pick: (s) => s.method,
    },
    {
      field: 'alteration',
      label: 'Alteration conflict',
      summary: 'Different alterations were stated across turns. Confirm which instruction applies.',
      pick: (s) => s.alteration,
    },
    {
      field: 'garment',
      label: 'Requested garment conflict',
      summary: 'More than one garment was named across turns. Confirm the requested garment.',
      pick: (s) => s.garment,
    },
  ];

  for (const cfg of singleTextFields) {
    const entries: Array<{
      value: string;
      key: string;
      turnId: string;
      sourceLabel: string;
      sourceQuote: string;
    }> = [];

    turns.forEach((turn, idx) => {
      const val = turn.extractedSnapshot ? cfg.pick(turn.extractedSnapshot).trim() : '';
      if (!val) return;
      const key = normalizeComparableToken(val);
      const workingText = (turn.translatedText || turn.originalText).trim();
      const existingIdx = entries.findIndex((e) => e.key === key);
      const item = {
        value: val,
        key,
        turnId: turn.id,
        sourceLabel: `Turn ${idx + 1} · ${formatSpeakerLabel(turn.speaker)}`,
        sourceQuote: clamp(workingText, 120),
      };
      if (existingIdx >= 0) {
        entries[existingIdx] = item;
      } else {
        entries.push(item);
      }
    });

    if (entries.length >= 2) {
      const id = `turn-conflict:${cfg.field}:${entries
        .map((e) => `${e.turnId}=${e.key}`)
        .join('|')}`;
      if (!resolvedConflictIds.has(id)) {
        conflicts.push({
          id,
          field: cfg.field,
          label: cfg.label,
          kind: 'turn-conflict',
          summary: cfg.summary,
          options: entries.map((e, i) => ({
            id: `${id}:opt-${i}`,
            value: e.value,
            displayValue: e.value,
            sourceLabel: e.sourceLabel,
            sourceQuote: e.sourceQuote,
          })),
        });
      }
    }
  }

  // 3. Manual-edit vs latest-turns conflicts (always surface both values with attribution)
  for (const mc of manualConflicts) {
    const id = `manual-conflict:${mc.field}:${normalizeComparableToken(mc.currentValue)}:${normalizeComparableToken(mc.extractedValue)}`;
    if (resolvedConflictIds.has(id)) continue;

    // Locate the most recent active turn mentioning the extracted value for source attribution
    let matchedSourceLabel = turns.length > 0 ? `Latest turns (${turns.length})` : 'Extracted transcript';
    let matchedQuote = '';
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      const t = turns[i];
      if (!t) continue;
      const text = (t.translatedText || t.originalText).trim();
      if (
        text.toLowerCase().includes(mc.extractedValue.toLowerCase()) ||
        (mc.field === 'amount' &&
          normalizeComparableToken(t.extractedSnapshot?.measurement || '') ===
            normalizeComparableToken(mc.extractedValue))
      ) {
        matchedSourceLabel = `Turn ${i + 1} · ${formatSpeakerLabel(t.speaker)}`;
        matchedQuote = clamp(text, 120);
        break;
      }
    }

    conflicts.push({
      id,
      field: mc.field,
      label: `${mc.label} differs from manual edit`,
      kind: 'manual-conflict',
      summary: 'Your manual edit differs from the latest turns. Choose which value to keep.',
      options: [
        {
          id: `${id}:manual`,
          value: mc.currentValue,
          displayValue: mc.currentValue,
          sourceLabel: 'Your manual edit',
          sourceQuote: 'Edited directly in the ticket form',
        },
        {
          id: `${id}:extracted`,
          value: mc.extractedValue,
          displayValue: mc.extractedValue,
          sourceLabel: matchedSourceLabel,
          sourceQuote: matchedQuote || mc.extractedValue,
        },
      ],
    });
  }

  // 4. Server-reported contradictions (e.g., "do not cut" vs "cut and hem")
  const serverContradictions = Array.isArray(extracted?.contradictions)
    ? extracted.contradictions
    : [];
  const hasTurnAmountConflict = conflicts.some((c) => c.field === 'amount');
  const hasTurnMethodConflict = conflicts.some((c) => c.field === 'method');

  serverContradictions.forEach((message, index) => {
    const clean = clamp(message, 180);
    if (!clean) return;
    // Avoid duplicating a server message if the exact field conflict is already listed with turn options
    if (hasTurnAmountConflict && /\b(measure|inch|cm|mm|length|amount)\b/i.test(clean)) {
      return;
    }
    if (hasTurnMethodConflict && /\b(cut|fold|method|hem)\b/i.test(clean)) {
      return;
    }
    const id = `contradiction:${index}:${normalizeComparableToken(clean)}`;
    if (resolvedConflictIds.has(id)) return;

    conflicts.push({
      id,
      field: 'instruction',
      label: 'Conflicting instruction detected',
      kind: 'contradiction',
      summary: clean,
      options: turns.slice(-2).map((t, offset) => {
        const turnNum = Math.max(1, turns.length - Math.min(2, turns.length) + offset + 1);
        const text = (t.translatedText || t.originalText).trim();
        return {
          id: `${id}:turn-${t.id}`,
          value: text,
          displayValue: clamp(text, 80),
          sourceLabel: `Turn ${turnNum} · ${formatSpeakerLabel(t.speaker)}`,
          sourceQuote: clamp(text, 120),
        };
      }),
    });
  });

  return conflicts;
}

export function buildTurnsForPersistence(
  turns: readonly DraftConversationTurn[],
  ownerLanguage: SupportedLanguage
): Array<{
  speaker: 'owner' | 'customer';
  sourceLanguage: SupportedLanguage;
  targetLanguage: SupportedLanguage;
  originalText: string;
  translatedText: string;
  createdAt?: string;
}> {
  return turns
    .filter((turn) => turn.originalText.trim().length > 0)
    .map((turn) => ({
      speaker: turn.speaker,
      sourceLanguage: mapBcp47ToFirestoreLanguage(turn.spokenLanguageCode, turn.originalText),
      targetLanguage: ownerLanguage,
      originalText: turn.originalText.trim(),
      translatedText: (turn.translatedText || turn.originalText).trim(),
      createdAt: turn.capturedAt,
    }));
}

// ---------------------------------------------------------------------------
// Microphone & Voice API error classification (clear user-facing distinctions)
// ---------------------------------------------------------------------------

export type MicIssueKind =
  | 'embedded-frame'
  | 'permission-denied'
  | 'no-device'
  | 'device-busy'
  | 'unsupported-browser';

export interface MicIssueState {
  kind: MicIssueKind;
  title: string;
  message: string;
  canRetryMic: boolean;
}

export function classifyMicrophoneError(
  err: unknown,
  context: { isEmbeddedFrame: boolean; isSecureContext?: boolean }
): MicIssueState {
  const name = err instanceof Error ? err.name : '';
  const rawMessage = err instanceof Error ? err.message.toLowerCase() : '';
  const policyBlocked =
    rawMessage.includes('permissions policy') ||
    rawMessage.includes('feature policy') ||
    rawMessage.includes('disallowed');

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    policyBlocked
  ) {
    if (context.isEmbeddedFrame || context.isSecureContext === false || policyBlocked) {
      return {
        kind: 'embedded-frame',
        title: 'Microphone blocked by embedded preview frame',
        message:
          'This embedded preview frame blocked microphone access. Open Before the Cut directly in a standalone HTTPS browser tab to record live audio, or use Type instead / Paste or dictate right away.',
        canRetryMic: true,
      };
    }
    return {
      kind: 'permission-denied',
      title: 'Microphone permission was denied',
      message:
        'Microphone access was denied by this browser or device. Allow microphone permission in your browser site settings and tap Try mic again, or use Type instead / Paste or dictate right away.',
      canRetryMic: true,
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      kind: 'no-device',
      title: 'No microphone found on this device',
      message:
        'No microphone input was detected on this device. Connect a microphone and try again, or switch to Type instead / Paste or dictate.',
      canRetryMic: true,
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      kind: 'device-busy',
      title: 'Microphone is busy in another app',
      message:
        'Your microphone is currently in use by another app or browser tab. Close the other app and tap Try mic again, or use Type instead.',
      canRetryMic: true,
    };
  }

  return {
    kind: 'unsupported-browser',
    title: 'In-browser recording is unavailable',
    message:
      'This browser context does not support in-browser audio recording. You can use Type instead or Paste / dictate wording right away.',
    canRetryMic: false,
  };
}

export type VoiceApiErrorKind =
  | 'not-configured'
  | 'auth'
  | 'invalid-input'
  | 'no-speech'
  | 'temporary';

export interface ClassifiedVoiceApiError {
  kind: VoiceApiErrorKind;
  status: number;
  code: string;
  message: string;
  retryable: boolean;
}

export function classifyVoiceApiError(params: {
  status: number;
  code?: string | null;
  serverError?: string | null;
  phase: 'transcribe' | 'extract';
}): ClassifiedVoiceApiError {
  const status = params.status;
  const code = (params.code || '').trim().toUpperCase();
  const serverMessage = (params.serverError || '').trim();

  if (status === 401 || status === 403 || code === 'AUTH_REQUIRED') {
    return {
      kind: 'auth',
      status,
      code: code || 'AUTH_REQUIRED',
      message:
        serverMessage ||
        'Your shop sign-in session could not be verified. Sign in again to use live voice capture, or continue typing manually.',
      retryable: false,
    };
  }

  if (
    status === 503 &&
    (!code ||
      code === 'TRANSCRIPTION_NOT_CONFIGURED' ||
      code === 'VOICE_NOT_CONFIGURED' ||
      code === 'SARVAM_NOT_CONFIGURED' ||
      code.endsWith('_NOT_CONFIGURED'))
  ) {
    return {
      kind: 'not-configured',
      status,
      code:
        code ||
        (params.phase === 'transcribe'
          ? 'TRANSCRIPTION_NOT_CONFIGURED'
          : 'VOICE_NOT_CONFIGURED'),
      message:
        serverMessage ||
        (params.phase === 'transcribe'
          ? 'Voice transcription is not configured yet on this server. Your microphone may still work once a voice provider key is configured — for now, use Type instead or Paste / dictate.'
          : 'Automatic voice translation and ticket extraction are not configured yet on this server. Your transcript is preserved — you can review or type details manually.'),
      retryable: false,
    };
  }

  if (status === 422 || code === 'NO_SPEECH_DETECTED') {
    return {
      kind: 'no-speech',
      status: status || 422,
      code: code || 'NO_SPEECH_DETECTED',
      message:
        serverMessage ||
        'No clear speech was detected in that clip. Try speaking closer to the mic or type below.',
      retryable: true,
    };
  }

  if (status === 400 || status === 415 || code === 'UNSUPPORTED_AUDIO_FORMAT' || code === 'INVALID_INPUT') {
    return {
      kind: 'invalid-input',
      status,
      code: code || 'INVALID_INPUT',
      message:
        serverMessage ||
        (params.phase === 'transcribe'
          ? 'This audio clip could not be processed. Try recording a brief clip or switch to Type instead.'
          : 'The transcript could not be processed as submitted. Edit the text or fill the form manually.'),
      retryable: false,
    };
  }

  return {
    kind: 'temporary',
    status,
    code: code || (status === 429 ? 'RATE_LIMITED' : status === 504 ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR'),
    message:
      serverMessage ||
      (params.phase === 'transcribe'
        ? 'Voice transcription had a temporary service error. Please try again or switch to Type instead.'
        : 'Could not update ticket details right now due to a temporary service error. Your transcript is preserved — retry or edit manually.'),
    retryable: true,
  };
}

// ---------------------------------------------------------------------------
// Blank draft factory, unspecified-garment check, and prioritized follow-up question
// ---------------------------------------------------------------------------

const UNSPECIFIED_GARMENT_VALUES = new Set([
  'garment',
  'garments',
  'item',
  'items',
  'cloth',
  'fabric',
  'material',
  'dress material',
  'piece',
  'piece of clothing',
  'outfit',
  'outfits',
  'clothes',
  'clothing',
  'apparel',
  'attire',
  'wear',
  'unspecified',
  'unknown',
  'not specified',
  'n/a',
  'none',
]);

// Matches generic garment/clothing/outfit placeholders (with optional determiners/generic adjectives)
// plus generic dress placeholders ("new dress", "a new dress", "some dress", "dress material"),
// while deliberately retaining actual standalone "dress" / "a dress" / "cotton dress" as a real garment.
const GENERIC_GARMENT_PLACEHOLDER_PATTERN =
  /^(?:(?:a|an|the|this|that|my|some|any|one|another)\s+)?(?:(?:new|custom|finished|stitched|tailored|altered|fresh|generic|unspecified|unknown)\s+)*(?:garments?|items?|cloth|fabric|material|pieces?(?:\s+of\s+clothing)?|outfits?|clothes|clothing|apparel|attire|wear)$/;

const GENERIC_DRESS_PLACEHOLDER_PATTERN =
  /^(?:(?:a|an|the|this|that|my|some|any|one|another)\s+)?(?:new|generic|unspecified|unknown|some|any|another)\s+dress$|^(?:(?:a|an|the|this|that|my)\s+)?dress\s+material$/;

const GENERIC_PLACEHOLDER_ALTERATION_PATTERN =
  /^(?:stitch|make|create|tailor|sew|turn(?:\s+into)?|convert(?:\s+into)?|alter|adjust)\s+(?:(?:a|an|the|this|that|my|some|any|one|another)\s+)?(?:(?:new|custom|finished|stitched|tailored|altered|fresh|generic|unspecified|unknown)\s+)*(?:garments?|items?|outfits?|clothes|clothing|pieces?(?:\s+of\s+clothing)?|new\s+dress)(?:\s+from\s+[a-z][a-z\s-]{1,40})?$/i;

function capitalizeFirst(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function isUnspecifiedGarmentValue(raw: string): boolean {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!normalized) return true;
  if (UNSPECIFIED_GARMENT_VALUES.has(normalized)) return true;
  if (GENERIC_GARMENT_PLACEHOLDER_PATTERN.test(normalized)) return true;
  if (GENERIC_DRESS_PLACEHOLDER_PATTERN.test(normalized)) return true;
  return false;
}

export function isGenericPlaceholderAlteration(raw: string): boolean {
  const normalized = raw
    .trim()
    .replace(/[.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!normalized) return false;
  return GENERIC_PLACEHOLDER_ALTERATION_PATTERN.test(normalized);
}

export function createBlankDraftState(): FormDraftState {
  return {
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
}

export type IntakeQuestionTarget =
  | 'garment'
  | 'alteration'
  | 'amount'
  | 'method'
  | 'conflict';

export interface IntakeFollowUpQuestion {
  id: string;
  targetField: IntakeQuestionTarget;
  fieldLabel: string;
  question: string;
  placeholder: string;
  quickHints: string[];
  reason: 'missing' | 'ambiguous' | 'conflict';
}

/**
 * Derives ONE prioritized conversational follow-up question purely from the
 * validated effective draft state — zero extra LLM calls.
 * Optional fields (pickup deadline, customer reference/contact) never block or prompt.
 */
export function deriveNextIntakeQuestion(params: {
  draft: FormDraftState;
  extracted: ExtractedVoiceDraft | null;
  criticalConflicts: readonly CriticalConflict[];
  turnsCount: number;
  dirtyFields?: ReadonlySet<MergeFieldKey>;
  ownerLanguage?: SupportedLanguage;
}): IntakeFollowUpQuestion | null {
  const { draft, extracted, criticalConflicts, turnsCount, dirtyFields, ownerLanguage = 'en' } =
    params;
  const isTamil = ownerLanguage === 'ta';
  const hasAnySignal =
    turnsCount > 0 ||
    Boolean(
      draft.garment.trim() ||
        draft.alteration.trim() ||
        draft.amount.trim() ||
        draft.method.trim() ||
        draft.notes.trim() ||
        draft.preservedPhrases.length > 0
    );

  if (!hasAnySignal) {
    return null;
  }

  // 1. Unresolved critical conflict takes highest priority
  if (criticalConflicts.length > 0) {
    const first = criticalConflicts[0];
    return {
      id: `q-conflict-${first.id}`,
      targetField: 'conflict',
      fieldLabel: first.label,
      question: first.summary,
      placeholder: isTamil
        ? 'எந்த விவரத்தை வைத்துக்கொள்ள வேண்டும் என்று தெளிவுபடுத்தவும்'
        : 'Clarify which detail to keep',
      quickHints: first.options.slice(0, 3).map((opt) => opt.displayValue),
      reason: 'conflict',
    };
  }

  // 2. Missing or unspecified garment
  if (!draft.garment.trim() || isUnspecifiedGarmentValue(draft.garment)) {
    return {
      id: 'q-missing-garment',
      targetField: 'garment',
      fieldLabel: 'Garment',
      question: isTamil
        ? 'எந்த உடையை தைக்க அல்லது மாற்ற வேண்டும்?'
        : 'Which garment are we making or altering?',
      placeholder: isTamil
        ? 'எ.கா. பிளவுஸ், குர்தா, பேண்ட்'
        : 'e.g. a blouse, silk kurta, trousers',
      quickHints: ['Blouse', 'Kurta', 'Trousers'],
      reason: 'missing',
    };
  }

  // 3. Missing alteration / operation
  if (!draft.alteration.trim()) {
    return {
      id: 'q-missing-alteration',
      targetField: 'alteration',
      fieldLabel: 'Alteration',
      question: isTamil
        ? `${draft.garment.trim()} — இதில் என்ன மாற்றம் செய்ய வேண்டும்?`
        : `What change should we make to the ${draft.garment.trim().toLowerCase()}?`,
      placeholder: isTamil
        ? 'எ.கா. கை குறைக்க, இடுப்பு இறுக்க, பிளவுஸ் தைக்க'
        : 'e.g. shorten sleeves, take in waist, stitch blouse',
      quickHints: ['Shorten sleeves', 'Shorten hem', 'Take in waist'],
      reason: 'missing',
    };
  }

  // 4. Missing or ambiguous measurement / amount
  const measurementAmbiguity = (extracted?.ambiguities ?? []).find((msg) =>
    /\b(short|length|measure|cm|inch|mm|amount|ambiguous)\b/i.test(msg)
  );
  if (!draft.amount.trim()) {
    return {
      id: measurementAmbiguity ? 'q-ambiguous-amount' : 'q-missing-amount',
      targetField: 'amount',
      fieldLabel: 'Amount',
      question: measurementAmbiguity
        ? measurementAmbiguity
        : isTamil
          ? 'சரியான அளவு என்ன? (எ.கா. கால் இன்ச், 2 செ.மீ)'
          : 'What exact measurement or amount should we use?',
      placeholder: isTamil
        ? 'எ.கா. கால் இன்ச், 9½ இன்ச், 2 செ.மீ'
        : 'e.g. quarter inch, 9½ inches, 2 cm',
      quickHints: ['1/4 inch', '1/2 inch', '1 inch'],
      reason: measurementAmbiguity ? 'ambiguous' : 'missing',
    };
  }
  if (measurementAmbiguity && !dirtyFields?.has('amount')) {
    return {
      id: 'q-ambiguous-amount',
      targetField: 'amount',
      fieldLabel: 'Amount',
      question: measurementAmbiguity,
      placeholder: isTamil
        ? 'எ.கா. 2 செ.மீ குறைக்க, இறுதி நீளம் 40 செ.மீ'
        : 'e.g. shorten by 2 cm, final length 40 cm',
      quickHints: [],
      reason: 'ambiguous',
    };
  }

  // 5. Missing method / finish
  if (!draft.method.trim()) {
    return {
      id: 'q-missing-method',
      targetField: 'method',
      fieldLabel: 'Method / finish',
      question: isTamil
        ? 'எப்படி முடிக்க வேண்டும் — மடித்து தைக்கவா, பிளைண்ட் ஹெம்மா அல்லது வெட்டவா?'
        : 'How should we finish it — fold only, blind hem, or cut?',
      placeholder: isTamil
        ? 'எ.கா. மடித்து தைக்கவும், வெட்ட வேண்டாம்'
        : 'e.g. fold only, do not cut, blind hem',
      quickHints: ['Fold only, do not cut', 'Blind hem', 'Overlock & hem'],
      reason: 'missing',
    };
  }

  return null;
}

/**
 * Applies a short direct reply (spoken or typed) to the targeted question field
 * so answers like "a blouse", "quarter inch", or "fold only, do not cut" populate
 * the active editable draft immediately without inventing unrelated fields.
 */
export function applyTargetedAnswerToDraft(
  current: FormDraftState,
  targetField: IntakeQuestionTarget,
  rawAnswer: string
): {
  nextDraft: FormDraftState;
  updatedFields: MergeFieldKey[];
} {
  const answer = rawAnswer.trim();
  if (!answer || targetField === 'conflict') {
    return { nextDraft: current, updatedFields: [] };
  }

  const nextDraft: FormDraftState = {
    ...current,
    preservedPhrases: [...current.preservedPhrases],
  };
  const updatedFields: MergeFieldKey[] = [];

  const addPhrase = (phrase: string) => {
    const clean = cleanPreservedPhrase(phrase);
    if (!clean) return;
    const key = normalizePreservedPhraseKey(clean);
    if (
      !nextDraft.preservedPhrases.some((p) => normalizePreservedPhraseKey(p) === key) &&
      nextDraft.preservedPhrases.length < 10
    ) {
      nextDraft.preservedPhrases.push(clean);
    }
  };

  if (targetField === 'garment') {
    const cleanedGarment = answer
      .replace(/^(?:it'?s\s+|make\s+|stitch\s+|for\s+)?(?:a|an|the)\s+/i, '')
      .replace(/[.!?]+$/g, '')
      .trim();
    if (cleanedGarment && !isUnspecifiedGarmentValue(cleanedGarment)) {
      const nextGarment = clamp(capitalizeFirst(cleanedGarment), 100);
      nextDraft.garment = nextGarment;
      updatedFields.push('garment');

      // If alteration still contains a generic placeholder (e.g. "Stitch new garment from silk saree"),
      // update it cleanly to reference the concrete garment without disturbing source/notes or manual edits.
      if (isGenericPlaceholderAlteration(nextDraft.alteration)) {
        const replaced = nextDraft.alteration.replace(
          /\b(?:(?:a|an|the|this|that|my|some|any|one|another)\s+)?(?:(?:new|custom|finished|stitched|tailored|altered|fresh|generic|unspecified|unknown)\s+)*(?:garments?|items?|outfits?|clothes|clothing|pieces?(?:\s+of\s+clothing)?|new\s+dress)\b/i,
          nextGarment.toLowerCase()
        );
        if (replaced && replaced !== nextDraft.alteration) {
          nextDraft.alteration = clamp(capitalizeFirst(replaced), 200);
          updatedFields.push('alteration');
        }
      }
    }
    return { nextDraft, updatedFields };
  }

  if (targetField === 'alteration') {
    nextDraft.alteration = clamp(capitalizeFirst(answer.replace(/[.!?]+$/g, '')), 200);
    updatedFields.push('alteration');

    // If the reply also states an explicit measurement & unit (e.g. "shorten sleeves by quarter inch"),
    // populate amount & unit cleanly without overwriting an existing value.
    if (!nextDraft.amount.trim()) {
      const embeddedFraction = preserveExactFraction('', answer);
      const embeddedMeasure = extractFallbackMeasurementFromText(answer);
      const embeddedUnitMatch = answer.match(
        /\b(inches|inch|in\.?|cms?|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|fingers?)\b/i
      );
      const embeddedAmount = embeddedMeasure?.measurement || embeddedFraction;
      if (embeddedAmount) {
        nextDraft.amount = clamp(embeddedAmount.replace(/\s+/g, ' '), 60);
        updatedFields.push('amount');
        const rawUnit = embeddedMeasure?.unit || (embeddedUnitMatch?.[1] ?? '');
        if (rawUnit) {
          const mapped = applyUnitToDraft(rawUnit);
          nextDraft.unit = mapped.unit;
          nextDraft.customUnit = mapped.customUnit;
          updatedFields.push('unit');
        }
      }
    }

    if (hasNonCutConstraint(answer)) {
      addPhrase('do not cut');
      if (!nextDraft.method.trim() && /\bfold\b/i.test(answer)) {
        nextDraft.method = 'Fold only, do not cut';
        updatedFields.push('method');
      }
    }

    return { nextDraft, updatedFields };
  }

  if (targetField === 'amount') {
    const parsedFraction = preserveExactFraction('', answer);
    const fallbackMeasure = extractFallbackMeasurementFromText(answer);
    const wordUnitMatch = answer.match(/\b(inches|inch|in\.?|cms?|centimet(?:er|re)s?|mm|millimet(?:er|re)s?|fingers?)\b/i);
    const spokenWordFraction =
      /\bthree[- ]quarters?\b/i.test(answer)
        ? '3/4'
        : /\bquarter\b/i.test(answer)
          ? '1/4'
          : /\bhalf\b/i.test(answer)
            ? '1/2'
            : '';
    const amountVal =
      fallbackMeasure?.measurement ||
      parsedFraction ||
      spokenWordFraction ||
      (answer.match(
        new RegExp(`(\\d+\\s*[${UNICODE_FRACTION_CHARS}]|[${UNICODE_FRACTION_CHARS}]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)`)
      )?.[1] ?? '');

    if (amountVal) {
      nextDraft.amount = clamp(amountVal.replace(/\s+/g, ' '), 60);
      updatedFields.push('amount');
      const rawUnit = fallbackMeasure?.unit || (wordUnitMatch?.[1] ?? '');
      if (rawUnit) {
        const mapped = applyUnitToDraft(rawUnit);
        nextDraft.unit = mapped.unit;
        nextDraft.customUnit = mapped.customUnit;
        updatedFields.push('unit');
      }
    }
    return { nextDraft, updatedFields };
  }

  if (targetField === 'method') {
    const cleanMethod = clamp(capitalizeFirst(answer.replace(/[.!?]+$/g, '')), 140);
    if (cleanMethod) {
      nextDraft.method = cleanMethod;
      updatedFields.push('method');
      if (hasNonCutConstraint(cleanMethod)) {
        addPhrase('do not cut');
        if (!hasNonCutConstraint(nextDraft.notes)) {
          nextDraft.notes = clamp(
            nextDraft.notes ? `${nextDraft.notes}; Do not cut` : 'Do not cut',
            300
          );
          updatedFields.push('notes');
        }
      }
    }
    return { nextDraft, updatedFields };
  }

  return { nextDraft, updatedFields };
}



