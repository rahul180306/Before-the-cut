export type SupportedLanguage = 'en' | 'ta';

export type TicketStatus =
  | 'Draft'
  | 'Awaiting confirmation'
  | 'Ready for work'
  | 'Completed'
  | 'Cancelled';

export type CancellableTicketStatus =
  | 'Draft'
  | 'Awaiting confirmation'
  | 'Ready for work';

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
  completedAt?: string;
  reopenedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  cancelledFromStatus?: CancellableTicketStatus;
  restoredAt?: string;
  importedFromGuestId?: string;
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

export class TicketStateConflictError extends Error {
  readonly code = 'TICKET_STATE_CONFLICT';
  readonly currentStatus: TicketStatus;
  readonly expectedStatus: TicketStatus | TicketStatus[];

  constructor(
    message: string,
    currentStatus: TicketStatus,
    expectedStatus: TicketStatus | TicketStatus[]
  ) {
    super(message);
    this.name = 'TicketStateConflictError';
    this.currentStatus = currentStatus;
    this.expectedStatus = expectedStatus;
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

export function isCancellableTicketStatus(status: TicketStatus): status is CancellableTicketStatus {
  return (
    status === 'Draft' ||
    status === 'Awaiting confirmation' ||
    status === 'Ready for work'
  );
}

export function validateAddRevisionAttempt(
  ticket: Pick<TicketRecord, 'status'>
): void {
  if (ticket.status === 'Completed') {
    throw new TicketStateConflictError(
      'Completed tickets are locked. Reopen this ticket before recording a correction.',
      ticket.status,
      ['Draft', 'Awaiting confirmation', 'Ready for work']
    );
  }
  if (ticket.status === 'Cancelled') {
    throw new TicketStateConflictError(
      'Cancelled tickets cannot be edited. Restore this ticket before recording a correction.',
      ticket.status,
      ['Draft', 'Awaiting confirmation', 'Ready for work']
    );
  }
}

export function validateConfirmationAttempt(
  ticket: Pick<TicketRecord, 'status' | 'latestRevisionNumber'>,
  expectedRevisionNumber: number
): void {
  if (ticket.status === 'Completed') {
    throw new TicketStateConflictError(
      'Completed tickets are locked and cannot be re-confirmed.',
      ticket.status,
      ['Draft', 'Awaiting confirmation']
    );
  }
  if (ticket.status === 'Cancelled') {
    throw new TicketStateConflictError(
      'Cancelled tickets cannot be confirmed. Restore this ticket first.',
      ticket.status,
      ['Draft', 'Awaiting confirmation']
    );
  }
  if (ticket.status === 'Ready for work') {
    throw new TicketStateConflictError(
      'This revision is already confirmed and ready for work.',
      ticket.status,
      ['Draft', 'Awaiting confirmation']
    );
  }
  if (expectedRevisionNumber !== ticket.latestRevisionNumber) {
    throw new StaleRevisionError(expectedRevisionNumber, ticket.latestRevisionNumber);
  }
}

export function validateMarkCompletedAttempt(
  ticket: Pick<TicketRecord, 'status' | 'latestRevisionNumber' | 'confirmedRevisionNumber'>,
  expectedRevisionNumber?: number
): void {
  if (ticket.status === 'Completed') {
    throw new TicketStateConflictError(
      'This ticket is already marked completed.',
      ticket.status,
      'Ready for work'
    );
  }
  if (ticket.status === 'Cancelled') {
    throw new TicketStateConflictError(
      'Cancelled tickets cannot be marked completed. Restore this ticket first.',
      ticket.status,
      'Ready for work'
    );
  }
  if (ticket.status !== 'Ready for work') {
    throw new TicketStateConflictError(
      'Confirm the latest instruction before marking this ticket completed.',
      ticket.status,
      'Ready for work'
    );
  }
  if (
    expectedRevisionNumber !== undefined &&
    expectedRevisionNumber !== ticket.latestRevisionNumber
  ) {
    throw new StaleRevisionError(expectedRevisionNumber, ticket.latestRevisionNumber);
  }
  if (ticket.confirmedRevisionNumber !== ticket.latestRevisionNumber) {
    throw new TicketStateConflictError(
      'Confirm the latest instruction before marking this ticket completed.',
      ticket.status,
      'Ready for work'
    );
  }
}

export function validateReopenAttempt(
  ticket: Pick<TicketRecord, 'status' | 'latestRevisionNumber' | 'confirmedRevisionNumber'>,
  expectedRevisionNumber?: number,
  latestRevision?: Pick<TicketRevisionRecord, 'revisionNumber' | 'status'> | null
): void {
  if (ticket.status !== 'Completed') {
    throw new TicketStateConflictError(
      ticket.status === 'Ready for work'
        ? 'This ticket is already open and ready for work.'
        : `Only completed tickets can be reopened (current status: ${ticket.status}).`,
      ticket.status,
      'Completed'
    );
  }
  if (
    expectedRevisionNumber !== undefined &&
    expectedRevisionNumber !== ticket.latestRevisionNumber
  ) {
    throw new StaleRevisionError(expectedRevisionNumber, ticket.latestRevisionNumber);
  }
  if (
    ticket.confirmedRevisionNumber <= 0 ||
    ticket.confirmedRevisionNumber !== ticket.latestRevisionNumber
  ) {
    throw new TicketStateConflictError(
      'This completed ticket cannot be reopened to Ready for work because its latest revision is not confirmed.',
      ticket.status,
      'Completed'
    );
  }
  if (
    latestRevision &&
    (latestRevision.revisionNumber !== ticket.latestRevisionNumber ||
      latestRevision.status !== 'Confirmed')
  ) {
    throw new TicketStateConflictError(
      'The latest revision is no longer confirmed, so this ticket cannot be reopened to Ready for work.',
      ticket.status,
      'Completed'
    );
  }
}

export function validateCancelAttempt(
  ticket: Pick<TicketRecord, 'status' | 'latestRevisionNumber'>,
  expectedStatus?: CancellableTicketStatus,
  expectedRevisionNumber?: number
): CancellableTicketStatus {
  if (ticket.status === 'Cancelled') {
    throw new TicketStateConflictError(
      'This ticket is already cancelled.',
      ticket.status,
      ['Draft', 'Awaiting confirmation', 'Ready for work']
    );
  }
  if (ticket.status === 'Completed') {
    throw new TicketStateConflictError(
      'Completed tickets must be reopened before they can be cancelled.',
      ticket.status,
      ['Draft', 'Awaiting confirmation', 'Ready for work']
    );
  }
  if (!isCancellableTicketStatus(ticket.status)) {
    throw new TicketStateConflictError(
      `Ticket cannot be cancelled from status ${ticket.status}.`,
      ticket.status,
      ['Draft', 'Awaiting confirmation', 'Ready for work']
    );
  }
  if (expectedStatus && ticket.status !== expectedStatus) {
    throw new TicketStateConflictError(
      `This ticket changed to ${ticket.status}. Refresh and review before cancelling.`,
      ticket.status,
      expectedStatus
    );
  }
  if (
    expectedRevisionNumber !== undefined &&
    expectedRevisionNumber !== ticket.latestRevisionNumber
  ) {
    throw new StaleRevisionError(expectedRevisionNumber, ticket.latestRevisionNumber);
  }
  return ticket.status;
}

export function resolveRestoreTargetStatus(
  ticket: Pick<TicketRecord, 'cancelledFromStatus' | 'confirmedRevisionNumber' | 'latestRevisionNumber'>
): CancellableTicketStatus | null {
  if (!ticket.cancelledFromStatus || !isCancellableTicketStatus(ticket.cancelledFromStatus)) {
    return null;
  }
  if (
    ticket.cancelledFromStatus === 'Ready for work' &&
    ticket.confirmedRevisionNumber !== ticket.latestRevisionNumber
  ) {
    return null;
  }
  return ticket.cancelledFromStatus;
}

export function validateRestoreAttempt(
  ticket: Pick<
    TicketRecord,
    'status' | 'cancelledFromStatus' | 'latestRevisionNumber' | 'confirmedRevisionNumber'
  >,
  expectedRevisionNumber?: number
): CancellableTicketStatus {
  if (ticket.status !== 'Cancelled') {
    throw new TicketStateConflictError(
      `Only cancelled tickets can be restored (current status: ${ticket.status}).`,
      ticket.status,
      'Cancelled'
    );
  }
  if (
    expectedRevisionNumber !== undefined &&
    expectedRevisionNumber !== ticket.latestRevisionNumber
  ) {
    throw new StaleRevisionError(expectedRevisionNumber, ticket.latestRevisionNumber);
  }
  const targetStatus = resolveRestoreTargetStatus(ticket);
  if (!targetStatus) {
    throw new TicketStateConflictError(
      'Cannot restore this ticket because its prior valid workflow status is missing or inconsistent.',
      ticket.status,
      'Cancelled'
    );
  }
  return targetStatus;
}

export const MAX_IMPORT_TRANSACTION_WRITES = 450;

const SAFE_FIRESTORE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function fnv1a32Hex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Deterministic cloud document ID bound to destinationUid + local guest ticketId.
 * Safe across retries, restarts, and multiple browser tabs without overwriting unrelated tickets.
 */
export function buildImportedCloudTicketId(
  destinationUid: string,
  sourceGuestTicketId: string
): string {
  const key = `${destinationUid.trim()}::${sourceGuestTicketId.trim()}`;
  const partA = fnv1a32Hex(key, 0x811c9dc5);
  const partB = fnv1a32Hex(`btc-import::${key}`, 0x9e3779b1);
  return `imp-${partA}${partB}`;
}

export function validateTicketBundleForCloudImport(
  detail: TicketDetail
): { ok: true } | { ok: false; reason: string } {
  if (!detail || !detail.ticket) {
    return { ok: false, reason: 'Ticket record is missing.' };
  }
  const { ticket, revisions, turns } = detail;

  if (!SAFE_FIRESTORE_ID_PATTERN.test(ticket.ticketId || '')) {
    return { ok: false, reason: 'Local ticket identifier is invalid.' };
  }
  if (!ticket.createdAt || !ticket.updatedAt || !ticket.instructionAt) {
    return { ok: false, reason: 'Ticket timestamps are incomplete.' };
  }
  if (ticket.ownerLanguage !== 'en' && ticket.ownerLanguage !== 'ta') {
    return { ok: false, reason: 'Ticket owner language is invalid.' };
  }
  if (ticket.customerLanguage !== 'en' && ticket.customerLanguage !== 'ta') {
    return { ok: false, reason: 'Ticket customer language is invalid.' };
  }
  const validStatuses: TicketStatus[] = [
    'Draft',
    'Awaiting confirmation',
    'Ready for work',
    'Completed',
    'Cancelled',
  ];
  if (!validStatuses.includes(ticket.status)) {
    return { ok: false, reason: `Unsupported ticket status: ${String(ticket.status)}.` };
  }
  if (
    !Number.isInteger(ticket.latestRevisionNumber) ||
    ticket.latestRevisionNumber < 1 ||
    ticket.latestRevisionNumber > 1000
  ) {
    return { ok: false, reason: 'Ticket revision count is out of valid range.' };
  }
  if (
    !Number.isInteger(ticket.confirmedRevisionNumber) ||
    ticket.confirmedRevisionNumber < 0 ||
    ticket.confirmedRevisionNumber > ticket.latestRevisionNumber
  ) {
    return { ok: false, reason: 'Confirmed revision number is inconsistent.' };
  }
  if (
    (ticket.status === 'Ready for work' || ticket.status === 'Completed') &&
    ticket.confirmedRevisionNumber !== ticket.latestRevisionNumber
  ) {
    return {
      ok: false,
      reason: 'Confirmed ticket status does not match its latest revision number.',
    };
  }
  if (ticket.status === 'Cancelled') {
    if (!ticket.cancelledAt || !ticket.cancelledFromStatus) {
      return { ok: false, reason: 'Cancelled ticket is missing cancellation metadata.' };
    }
    if (!resolveRestoreTargetStatus(ticket)) {
      return { ok: false, reason: 'Cancelled ticket has an invalid prior status.' };
    }
  }
  if (!Array.isArray(revisions) || revisions.length === 0) {
    return { ok: false, reason: 'Ticket has no saved revisions to import.' };
  }
  const seenRevNumbers = new Set<number>();
  let maxRev = 0;
  for (const rev of revisions) {
    if (
      !Number.isInteger(rev.revisionNumber) ||
      rev.revisionNumber < 1 ||
      rev.revisionNumber > 1000 ||
      seenRevNumbers.has(rev.revisionNumber)
    ) {
      return { ok: false, reason: 'Ticket revision history contains invalid or duplicate numbers.' };
    }
    seenRevNumbers.add(rev.revisionNumber);
    if (rev.revisionNumber > maxRev) maxRev = rev.revisionNumber;
    if (rev.spokenLanguage !== 'en' && rev.spokenLanguage !== 'ta') {
      return { ok: false, reason: `Revision #${rev.revisionNumber} has an invalid language.` };
    }
    if (rev.translatedLanguage !== 'en' && rev.translatedLanguage !== 'ta') {
      return { ok: false, reason: `Revision #${rev.revisionNumber} has an invalid language.` };
    }
  }
  if (maxRev !== ticket.latestRevisionNumber) {
    return {
      ok: false,
      reason: 'Ticket revision history does not match its latest revision number.',
    };
  }
  if (!Array.isArray(turns)) {
    return { ok: false, reason: 'Ticket transcript history is malformed.' };
  }
  for (const turn of turns) {
    if (turn.speaker !== 'owner' && turn.speaker !== 'customer') {
      return { ok: false, reason: 'A saved transcript turn has an invalid speaker.' };
    }
    if (
      (turn.sourceLanguage !== 'en' && turn.sourceLanguage !== 'ta') ||
      (turn.targetLanguage !== 'en' && turn.targetLanguage !== 'ta')
    ) {
      return { ok: false, reason: 'A saved transcript turn has an invalid language.' };
    }
  }

  // Firestore single-transaction limit is 500 writes (shop update + ticket + revisions + turns)
  const totalWrites = 2 + revisions.length + turns.length;
  if (totalWrites > MAX_IMPORT_TRANSACTION_WRITES) {
    return {
      ok: false,
      reason: `Ticket has too many revisions and transcript entries (${totalWrites} records) for a single atomic import.`,
    };
  }

  return { ok: true };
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
