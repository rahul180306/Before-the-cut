export type SupportedLanguage = 'en' | 'ta';

export type TicketStatus =
  | 'Draft'
  | 'Awaiting confirmation'
  | 'Ready for work'
  | 'Completed';

export type RevisionStatus =
  | 'Draft'
  | 'Awaiting confirmation'
  | 'Confirmed'
  | 'Superseded';

export interface ShopProfile {
  shopId: string;
  shopCode: string;
  shopName: string;
  ownerName: string;
  ownerEmail?: string;
  timezone: string;
  defaultOwnerLanguage: SupportedLanguage;
  defaultCustomerLanguage: SupportedLanguage;
  nextTicketSequence: number;
  createdAt: string;
  updatedAt: string;
}

export interface AlterationFields {
  garment: string;
  alteration: string;
  measurement: string;
  unit: string;
  method: string;
  pickupDeadline: string;
  preservedPhrases: string[];
  notes: string;
}

export interface RevisionFieldChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface TicketRecord {
  ticketId: string;
  shopId: string;
  ticketNumber: string;
  customerName: string;
  customerReference: string;
  garment: string;
  status: TicketStatus;
  ownerLanguage: SupportedLanguage;
  customerLanguage: SupportedLanguage;
  latestInstructionSummary: string;
  latestConfirmedInstruction: string;
  latestFields: AlterationFields;
  latestRevisionNumber: number;
  confirmedRevisionNumber: number;
  instructionAt: string;
  pickupDeadline: string;
  createdAt: string;
  updatedAt: string;
}

export interface TicketRevisionRecord {
  revisionId: string;
  revisionNumber: number;
  ticketId: string;
  shopId: string;
  spokenLanguage: SupportedLanguage;
  translatedLanguage: SupportedLanguage;
  originalTranscript: string;
  translatedText: string;
  instructionSummary: string;
  fields: AlterationFields;
  changes: RevisionFieldChange[];
  missingFields: string[];
  instructionAt: string;
  status: RevisionStatus;
  confirmedAt?: string;
  createdAt: string;
}

export interface ConversationTurnRecord {
  turnId: string;
  ticketId: string;
  shopId: string;
  speaker: 'owner' | 'customer';
  sourceLanguage: SupportedLanguage;
  targetLanguage: SupportedLanguage;
  originalText: string;
  translatedText: string;
  revisionNumber: number;
  createdAt: string;
}

export interface TicketDetail {
  ticket: TicketRecord;
  revisions: TicketRevisionRecord[];
  turns: ConversationTurnRecord[];
}

export class StaleRevisionError extends Error {
  readonly code = 'STALE_REVISION';
  readonly attemptedRevisionNumber: number;
  readonly latestRevisionNumber: number;

  constructor(attemptedRevisionNumber: number, latestRevisionNumber: number) {
    super(
      `Revision #${attemptedRevisionNumber} is out of date. Revision #${latestRevisionNumber} is now the latest instruction and must be reviewed before confirming.`
    );
    this.name = 'StaleRevisionError';
    this.attemptedRevisionNumber = attemptedRevisionNumber;
    this.latestRevisionNumber = latestRevisionNumber;
  }
}

export const LANGUAGE_LABELS: Record<SupportedLanguage, { name: string; native: string; short: string }> = {
  en: { name: 'English', native: 'English', short: 'EN' },
  ta: { name: 'Tamil', native: 'தமிழ்', short: 'TA' },
};

export const EMPTY_ALTERATION_FIELDS: AlterationFields = {
  garment: '',
  alteration: '',
  measurement: '',
  unit: '',
  method: '',
  pickupDeadline: '',
  preservedPhrases: [],
  notes: '',
};

export function clampText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function sanitizeAlterationFields(input: Partial<AlterationFields> | undefined | null): AlterationFields {
  const safe = input ?? {};
  const phrasesRaw = Array.isArray(safe.preservedPhrases) ? safe.preservedPhrases : [];
  const seen = new Set<string>();
  const preservedPhrases: string[] = [];
  for (const item of phrasesRaw) {
    const cleaned = clampText(item, 60);
    if (cleaned && !seen.has(cleaned.toLowerCase()) && preservedPhrases.length < 10) {
      seen.add(cleaned.toLowerCase());
      preservedPhrases.push(cleaned);
    }
  }

  return {
    garment: clampText(safe.garment, 100),
    alteration: clampText(safe.alteration, 200),
    measurement: clampText(safe.measurement, 60),
    unit: clampText(safe.unit, 32),
    method: clampText(safe.method, 140),
    pickupDeadline: clampText(safe.pickupDeadline, 64),
    preservedPhrases,
    notes: clampText(safe.notes, 300),
  };
}

export function formatTicketNumber(sequence: number): string {
  const safe = Math.max(1, Math.min(999999, Math.floor(sequence)));
  return `BTC-${String(safe).padStart(4, '0')}`;
}

export function generateShopCode(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  let n = hash || 1337;
  for (let i = 0; i < 4; i += 1) {
    suffix += alphabet[n % alphabet.length];
    n = Math.floor(n / alphabet.length) + 7;
  }
  return `BTC-SHOP-${suffix}`;
}

export function buildInitialShopProfile(
  user: { uid: string; displayName?: string | null },
  now: string = new Date().toISOString()
): ShopProfile {
  const ownerName = clampText(user.displayName || 'Shop Owner', 80) || 'Shop Owner';
  const firstWord = ownerName.split(/\s+/)[0] || 'Tailor';
  const safeTimezone = clampText(getShopTimezone(), 64) || 'Asia/Kolkata';

  return {
    shopId: user.uid,
    shopCode: generateShopCode(user.uid),
    shopName: clampText(`${firstWord}'s Tailoring Studio`, 80) || 'Tailoring Studio',
    ownerName,
    timezone: safeTimezone,
    defaultOwnerLanguage: 'en',
    defaultCustomerLanguage: 'ta',
    nextTicketSequence: 1,
    createdAt: now,
    updatedAt: now,
  };
}

export function redactFirestorePath(path: string | null): string | null {
  if (!path) return null;
  return path
    .replace(/^shops\/[^/]+/, 'shops/{uid}')
    .replace(/\/tickets\/[^/]+/, '/tickets/{ticketId}')
    .replace(/\/revisions\/[^/]+/, '/revisions/{revisionId}')
    .replace(/\/turns\/[^/]+/, '/turns/{turnId}');
}

export function extractFirestoreErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const rawCode = String((error as { code?: unknown }).code || '').trim();
    if (rawCode) {
      return rawCode.replace(/^firestore\//, '');
    }
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (/missing or insufficient permissions/i.test(msg) || /permission[-_]denied/i.test(msg)) {
    return 'permission-denied';
  }
  if (/unauthenticated/i.test(msg)) {
    return 'unauthenticated';
  }
  if (/offline|unavailable|network/i.test(msg)) {
    return 'unavailable';
  }
  if (/failed-precondition/i.test(msg)) {
    return 'failed-precondition';
  }
  if (/aborted/i.test(msg)) {
    return 'aborted';
  }
  return 'unknown';
}

export function buildInstructionSummary(fields: AlterationFields): string {
  const parts: string[] = [];
  if (fields.garment) parts.push(fields.garment);
  if (fields.alteration) parts.push(fields.alteration);

  const measure = [fields.measurement, fields.unit].filter(Boolean).join(' ').trim();
  if (measure) parts.push(measure);
  if (fields.method) parts.push(fields.method);

  if (fields.preservedPhrases.length > 0) {
    const lowerSummary = parts.join(' ').toLowerCase();
    const extraPhrases = fields.preservedPhrases.filter(
      (phrase) => !lowerSummary.includes(phrase.toLowerCase())
    );
    if (extraPhrases.length > 0) {
      parts.push(extraPhrases.join(', '));
    }
  }

  const combined = parts.join(' · ').trim();
  return clampText(combined || fields.notes || 'Alteration details pending', 600);
}

export function detectMissingFields(fields: AlterationFields): string[] {
  const missing: string[] = [];
  if (!fields.garment) missing.push('garment');
  if (!fields.alteration) missing.push('alteration');
  if (!fields.measurement) missing.push('measurement');
  if (!fields.method) missing.push('method');
  return missing;
}

const FIELD_DIFF_KEYS: Array<{ key: keyof AlterationFields; label: string }> = [
  { key: 'garment', label: 'Garment' },
  { key: 'alteration', label: 'Alteration' },
  { key: 'measurement', label: 'Measurement' },
  { key: 'unit', label: 'Unit' },
  { key: 'method', label: 'Method / Finish' },
  { key: 'pickupDeadline', label: 'Pickup deadline' },
  { key: 'preservedPhrases', label: 'Critical phrases' },
  { key: 'notes', label: 'Notes' },
];

export function computeFieldChanges(
  previous: AlterationFields | null | undefined,
  next: AlterationFields
): RevisionFieldChange[] {
  if (!previous) return [];
  const changes: RevisionFieldChange[] = [];

  for (const { key, label } of FIELD_DIFF_KEYS) {
    const beforeVal = Array.isArray(previous[key])
      ? (previous[key] as string[]).join(', ')
      : String(previous[key] ?? '').trim();
    const afterVal = Array.isArray(next[key])
      ? (next[key] as string[]).join(', ')
      : String(next[key] ?? '').trim();

    if (beforeVal.toLowerCase() !== afterVal.toLowerCase()) {
      changes.push({
        field: key,
        label,
        before: beforeVal || '—',
        after: afterVal || '—',
      });
    }
  }

  return changes.slice(0, 16);
}

export function validateConfirmationAttempt(
  ticket: Pick<TicketRecord, 'status' | 'latestRevisionNumber'>,
  expectedRevisionNumber: number
): void {
  if (ticket.status === 'Completed') {
    throw new Error('Completed tickets are locked and cannot be re-confirmed.');
  }
  if (expectedRevisionNumber !== ticket.latestRevisionNumber) {
    throw new StaleRevisionError(expectedRevisionNumber, ticket.latestRevisionNumber);
  }
}

export function getShopTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function formatShopTimestamp(isoString: string | undefined, timezone?: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone || undefined,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatPickupDeadlineDisplay(value: string | undefined, timezone?: string): string {
  if (!value || !value.trim()) return 'Not set';
  const trimmed = value.trim();
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && /\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return formatShopTimestamp(parsed.toISOString(), timezone);
  }
  return trimmed;
}

export function toDatetimeLocalValue(isoOrLocal: string | undefined): string {
  if (!isoOrLocal) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(isoOrLocal)) return isoOrLocal;
  const date = new Date(isoOrLocal);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Mirrors firestore.rules Action 4: only a completed ticket can be reopened, back to Ready for work. */
export function canReopenTicket(
  ticket: Pick<TicketRecord, 'status'>
): boolean {
  return ticket.status === 'Completed';
}

/** Ticket fields after reopening an accidentally completed ticket (revisions untouched). */
export function buildReopenedTicket(ticket: TicketRecord, nowIso: string): TicketRecord {
  if (!canReopenTicket(ticket)) {
    throw new Error('Only completed tickets can be reopened.');
  }
  return { ...ticket, status: 'Ready for work', updatedAt: nowIso };
}

/** Ticket id of the built-in guest demo sample; never carried into a real shop. */
export const GUEST_SAMPLE_TICKET_ID = 'btc-0017';

/**
 * Re-key a guest-mode ticket (with its revisions and turns) for a real shop.
 * Status, revision numbers and confirmed revision stay exactly as they were.
 */
export function remapGuestTicket(
  detail: TicketDetail,
  newTicketId: string,
  newTicketNumber: string,
  shopId: string
): TicketDetail {
  return {
    ticket: { ...detail.ticket, ticketId: newTicketId, ticketNumber: newTicketNumber, shopId },
    revisions: detail.revisions.map((r) => ({ ...r, ticketId: newTicketId, shopId })),
    turns: detail.turns.map((t) => ({ ...t, ticketId: newTicketId, shopId })),
  };
}
