import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { getFirebaseServices, handleFirestoreError, OperationType } from './firebase';
import {
  buildImportedCloudTicketId,
  buildInitialShopProfile,
  buildReopenedTicket,
  GUEST_SAMPLE_TICKET_ID,
  remapGuestTicket,
  buildInstructionSummary,
  clampText,
  computeFieldChanges,
  detectMissingFields,
  formatTicketNumber,
  getShopTimezone,
  sanitizeAlterationFields,
  validateAddRevisionAttempt,
  validateConfirmationAttempt,
  validateMarkCompletedAttempt,
  validateTicketBundleForCloudImport,
  resolveRestoreTargetStatus,
  isCancellableTicketStatus,
  type AlterationFields,
  type CancellableTicketStatus,
  type ConversationTurnRecord,
  type ShopProfile,
  type SupportedLanguage,
  type TicketDetail,
  type TicketRecord,
  type TicketRevisionRecord,
  type TicketStatus,
} from './types';

export type StorageMode = 'firebase' | 'preview';

export type GuestTicketOrigin = 'seeded-demo' | 'guest-sample' | 'guest-created';

export const SEEDED_DEMO_TICKET_ID = GUEST_SAMPLE_TICKET_ID;

export interface ImportedTicketRecordMeta {
  cloudTicketId: string;
  cloudTicketNumber: string;
  importedAt: string;
}

export interface GuestImportCandidate {
  sourceTicketId: string;
  ticketNumber: string;
  garment: string;
  status: TicketStatus;
  latestRevisionNumber: number;
  createdAt: string;
  updatedAt: string;
  detail: TicketDetail;
}

export interface GuestExcludedSample {
  sourceTicketId: string;
  ticketNumber: string;
  garment: string;
  origin: 'seeded-demo' | 'guest-sample';
  reason: string;
}

export interface GuestAlreadyImportedItem {
  sourceTicketId: string;
  ticketNumber: string;
  garment: string;
  cloudTicketId: string;
  cloudTicketNumber: string;
  importedAt: string;
}

export interface GuestImportInventory {
  eligible: GuestImportCandidate[];
  excludedSamples: GuestExcludedSample[];
  alreadyImported: GuestAlreadyImportedItem[];
}

export interface GuestImportItemResult {
  sourceTicketId: string;
  sourceTicketNumber: string;
  garment: string;
  status: 'imported' | 'already-imported' | 'failed';
  cloudTicketId?: string;
  cloudTicketNumber?: string;
  error?: string;
}

export interface GuestImportSummary {
  destinationUid: string;
  imported: GuestImportItemResult[];
  alreadyImported: GuestImportItemResult[];
  failed: GuestImportItemResult[];
  excludedCount: number;
  abortedReason?: string;
}

export interface ImportGuestTicketsInput {
  destinationUid: string;
  getCurrentUid?: () => string | null;
  sourceTicketIds?: string[];
  onProgress?: (done: number, total: number) => void;
}

const PREVIEW_STORAGE_KEY = 'btc_preview_workspace_v1';

interface PreviewStoreState {
  shop: ShopProfile;
  tickets: Record<string, TicketRecord>;
  revisions: Record<string, TicketRevisionRecord[]>;
  turns: Record<string, ConversationTurnRecord[]>;
  ticketOrigins?: Record<string, GuestTicketOrigin>;
  importedByUid?: Record<string, Record<string, ImportedTicketRecordMeta>>;
}

const previewListeners = new Set<() => void>();

function notifyPreviewListeners() {
  for (const listener of previewListeners) {
    listener();
  }
}

function createDefaultPreviewState(): PreviewStoreState {
  const now = new Date();
  const earlier = new Date(now.getTime() - 1000 * 60 * 95).toISOString();
  const pickup = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 2).toISOString();
  const shopId = 'preview-shop-owner';

  const shop: ShopProfile = {
    shopId,
    shopCode: 'BTC-SHOP-DEMO',
    shopName: 'Kaveri Bespoke Tailors',
    ownerName: 'Ananya Sundaram',
    ownerEmail: 'preview@beforethecut.local',
    timezone: getShopTimezone(),
    defaultOwnerLanguage: 'en',
    defaultCustomerLanguage: 'ta',
    nextTicketSequence: 18,
    createdAt: earlier,
    updatedAt: earlier,
  };

  const sampleFields: AlterationFields = {
    garment: 'Silk saree blouse',
    alteration: 'Shorten both sleeves',
    measurement: '1/2',
    unit: 'inch',
    method: 'Hem with hand stitch, keep lining intact',
    pickupDeadline: pickup,
    preservedPhrases: ['both sleeves', 'half an inch'],
    notes: 'Preview sample ticket',
  };

  const ticketId = 'btc-0017';
  const summary = buildInstructionSummary(sampleFields);

  const sampleTicket: TicketRecord = {
    ticketId,
    shopId,
    ticketNumber: 'BTC-0017',
    customerName: 'Meenakshi R.',
    customerReference: 'Walk-in #42',
    garment: sampleFields.garment,
    status: 'Ready for work',
    ownerLanguage: 'en',
    customerLanguage: 'ta',
    latestInstructionSummary: summary,
    latestConfirmedInstruction: summary,
    latestFields: sampleFields,
    latestRevisionNumber: 1,
    confirmedRevisionNumber: 1,
    instructionAt: earlier,
    pickupDeadline: pickup,
    createdAt: earlier,
    updatedAt: earlier,
  };

  const sampleRev: TicketRevisionRecord = {
    revisionId: 'rev-0001',
    revisionNumber: 1,
    ticketId,
    shopId,
    spokenLanguage: 'ta',
    translatedLanguage: 'en',
    originalTranscript: 'ரெண்டு கையிலும் அரை இன்ச் குறைச்சு ஹெம் பண்ணி கொடுங்க.',
    translatedText: 'Please shorten both sleeves by half an inch and hem them.',
    instructionSummary: summary,
    fields: sampleFields,
    changes: [],
    missingFields: [],
    instructionAt: earlier,
    status: 'Confirmed',
    confirmedAt: earlier,
    createdAt: earlier,
  };

  const sampleTurn: ConversationTurnRecord = {
    turnId: 'turn-0001',
    ticketId,
    shopId,
    speaker: 'customer',
    sourceLanguage: 'ta',
    targetLanguage: 'en',
    originalText: sampleRev.originalTranscript,
    translatedText: sampleRev.translatedText,
    revisionNumber: 1,
    createdAt: earlier,
  };

  return {
    shop,
    tickets: { [ticketId]: sampleTicket },
    revisions: { [ticketId]: [sampleRev] },
    turns: { [ticketId]: [sampleTurn] },
    ticketOrigins: { [ticketId]: 'seeded-demo' },
    importedByUid: {},
  };
}

function readExistingPreviewStateWithoutSeeding(): PreviewStoreState | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PreviewStoreState;
    if (!parsed?.shop?.shopId || !parsed.tickets) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function readPreviewState(): PreviewStoreState {
  if (typeof window === 'undefined') {
    return createDefaultPreviewState();
  }
  try {
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) {
      const initial = createDefaultPreviewState();
      window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as PreviewStoreState;
    if (!parsed?.shop?.shopId || !parsed.tickets) {
      const initial = createDefaultPreviewState();
      window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    return parsed;
  } catch {
    return createDefaultPreviewState();
  }
}

function writePreviewState(state: PreviewStoreState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(state));
    notifyPreviewListeners();
  } catch {
    // Ignore storage quota errors
  }
}

const inFlightShopSetup = new Map<string, Promise<ShopProfile>>();

export { buildInitialShopProfile };

export async function ensureShopProfile(
  mode: StorageMode,
  user: { uid: string; displayName?: string | null; email?: string | null }
): Promise<ShopProfile> {
  if (mode === 'preview') {
    return readPreviewState().shop;
  }

  const existingPromise = inFlightShopSetup.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<ShopProfile> => {
    const services = getFirebaseServices();
    if (!services) {
      throw new Error('Firebase services are not configured.');
    }

    const shopPath = `shops/${user.uid}`;
    const shopRef = doc(services.db, 'shops', user.uid);

    // 1. Fast path: returning owner or reload — pure read, zero writes, preserves shopCode & nextTicketSequence
    try {
      const existing = await getDoc(shopRef);
      if (existing.exists()) {
        return existing.data() as ShopProfile;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, shopPath);
    }

    // 2. First-time creation inside a transaction so concurrent tabs/retries never turn a create into an update
    try {
      return await runTransaction(services.db, async (tx) => {
        const snap = await tx.get(shopRef);
        if (snap.exists()) {
          return snap.data() as ShopProfile;
        }
        const profile = buildInitialShopProfile({
          uid: user.uid,
          ...(user.displayName === undefined
            ? {}
            : { displayName: user.displayName }),
        });
        tx.set(shopRef, profile);
        return profile;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, shopPath);
    }
  })();

  inFlightShopSetup.set(user.uid, run);
  try {
    return await run;
  } finally {
    if (inFlightShopSetup.get(user.uid) === run) {
      inFlightShopSetup.delete(user.uid);
    }
  }
}

export async function updateShopProfile(
  mode: StorageMode,
  shopId: string,
  updates: {
    shopName: string;
    ownerName: string;
    timezone?: string;
    defaultOwnerLanguage?: SupportedLanguage;
    defaultCustomerLanguage?: SupportedLanguage;
  }
): Promise<ShopProfile> {
  const cleanShopName = clampText(updates.shopName, 80) || 'Tailoring Studio';
  const cleanOwnerName = clampText(updates.ownerName, 80) || 'Shop Owner';
  const now = new Date().toISOString();

  if (mode === 'preview') {
    const state = readPreviewState();
    state.shop = {
      ...state.shop,
      shopName: cleanShopName,
      ownerName: cleanOwnerName,
      timezone: updates.timezone ? clampText(updates.timezone, 64) : state.shop.timezone,
      defaultOwnerLanguage: updates.defaultOwnerLanguage ?? state.shop.defaultOwnerLanguage,
      defaultCustomerLanguage: updates.defaultCustomerLanguage ?? state.shop.defaultCustomerLanguage,
      updatedAt: now,
    };
    writePreviewState(state);
    return state.shop;
  }

  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase services are not configured.');
  }

  const shopPath = `shops/${shopId}`;
  const shopRef = doc(services.db, 'shops', shopId);
  try {
    const snap = await getDoc(shopRef);
    if (!snap.exists()) {
      throw new Error('Shop profile not found.');
    }
    const existing = snap.data() as ShopProfile;
    const updated: ShopProfile = {
      ...existing,
      shopName: cleanShopName,
      ownerName: cleanOwnerName,
      timezone: updates.timezone ? clampText(updates.timezone, 64) : existing.timezone,
      defaultOwnerLanguage: updates.defaultOwnerLanguage ?? existing.defaultOwnerLanguage,
      defaultCustomerLanguage: updates.defaultCustomerLanguage ?? existing.defaultCustomerLanguage,
      updatedAt: now,
    };
    await updateDoc(shopRef, {
      shopName: updated.shopName,
      ownerName: updated.ownerName,
      timezone: updated.timezone,
      defaultOwnerLanguage: updated.defaultOwnerLanguage,
      defaultCustomerLanguage: updated.defaultCustomerLanguage,
      updatedAt: updated.updatedAt,
    });
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, shopPath);
  }
}

export function subscribeTickets(
  mode: StorageMode,
  shopId: string,
  onData: (tickets: TicketRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (mode === 'preview') {
    const emit = () => {
      const state = readPreviewState();
      const sorted = Object.values(state.tickets).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
      onData(sorted);
    };
    emit();
    previewListeners.add(emit);
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === PREVIEW_STORAGE_KEY) emit();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }
    return () => {
      previewListeners.delete(emit);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }

  const services = getFirebaseServices();
  if (!services) {
    onError(new Error('Firebase services are not configured.'));
    return () => {};
  }

  const ticketsPath = `shops/${shopId}/tickets`;
  const q = query(
    collection(services.db, 'shops', shopId, 'tickets'),
    orderBy('updatedAt', 'desc')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const tickets = snapshot.docs.map((d) => d.data() as TicketRecord);
      onData(tickets);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, ticketsPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function getTicketDetail(
  mode: StorageMode,
  shopId: string,
  ticketId: string
): Promise<TicketDetail | null> {
  if (mode === 'preview') {
    const state = readPreviewState();
    const ticket = state.tickets[ticketId];
    if (!ticket) return null;
    const revisions = [...(state.revisions[ticketId] ?? [])].sort(
      (a, b) => b.revisionNumber - a.revisionNumber
    );
    const turns = [...(state.turns[ticketId] ?? [])].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return { ticket, revisions, turns };
  }

  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase services are not configured.');
  }

  const ticketPath = `shops/${shopId}/tickets/${ticketId}`;
  try {
    const ticketRef = doc(services.db, 'shops', shopId, 'tickets', ticketId);
    const ticketSnap = await getDoc(ticketRef);
    if (!ticketSnap.exists()) return null;

    const revSnap = await getDocs(
      query(
        collection(services.db, 'shops', shopId, 'tickets', ticketId, 'revisions'),
        orderBy('revisionNumber', 'desc')
      )
    );
    const turnSnap = await getDocs(
      query(
        collection(services.db, 'shops', shopId, 'tickets', ticketId, 'turns'),
        orderBy('createdAt', 'asc')
      )
    );

    return {
      ticket: ticketSnap.data() as TicketRecord,
      revisions: revSnap.docs.map((d) => d.data() as TicketRevisionRecord),
      turns: turnSnap.docs.map((d) => d.data() as ConversationTurnRecord),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, ticketPath);
  }
}

export interface CreateTicketInput {
  clientTicketId?: string;
  localOrigin?: 'guest-created' | 'guest-sample';
  customerName: string;
  customerReference: string;
  ownerLanguage: SupportedLanguage;
  customerLanguage: SupportedLanguage;
  spokenLanguage: SupportedLanguage;
  translatedLanguage: SupportedLanguage;
  originalTranscript: string;
  translatedText: string;
  fields: AlterationFields;
  instructionAt?: string;
  modeAction: 'draft' | 'awaiting' | 'confirm';
  turns?: Array<{
    speaker: 'owner' | 'customer';
    sourceLanguage: SupportedLanguage;
    targetLanguage: SupportedLanguage;
    originalText: string;
    translatedText: string;
    createdAt?: string;
  }>;
}

export async function createTicketWithRevision(
  mode: StorageMode,
  shopId: string,
  input: CreateTicketInput
): Promise<TicketDetail> {
  const now = new Date().toISOString();
  const instructionAt = input.instructionAt || now;
  const cleanFields = sanitizeAlterationFields(input.fields);
  const summary = buildInstructionSummary(cleanFields);
  const missingFields = detectMissingFields(cleanFields);
  const isConfirm = input.modeAction === 'confirm';
  const ticketStatus: TicketStatus = isConfirm
    ? 'Ready for work'
    : input.modeAction === 'awaiting'
      ? 'Awaiting confirmation'
      : 'Draft';
  const safeClientTicketId = input.clientTicketId
    ? input.clientTicketId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
    : '';

  if (mode === 'preview') {
    const state = readPreviewState();
    if (safeClientTicketId && state.tickets[safeClientTicketId]) {
      return {
        ticket: state.tickets[safeClientTicketId],
        revisions: state.revisions[safeClientTicketId] ?? [],
        turns: state.turns[safeClientTicketId] ?? [],
      };
    }
    const seq = state.shop.nextTicketSequence;
    const ticketNumber = formatTicketNumber(seq);
    const ticketId = safeClientTicketId || ticketNumber.toLowerCase();

    state.shop = {
      ...state.shop,
      nextTicketSequence: seq + 1,
      updatedAt: now,
    };

    const ticket: TicketRecord = {
      ticketId,
      shopId,
      ticketNumber,
      customerName: clampText(input.customerName, 100),
      customerReference: clampText(input.customerReference, 60),
      garment: cleanFields.garment || 'Garment pending',
      status: ticketStatus,
      ownerLanguage: input.ownerLanguage,
      customerLanguage: input.customerLanguage,
      latestInstructionSummary: summary,
      latestConfirmedInstruction: isConfirm ? summary : '',
      latestFields: cleanFields,
      latestRevisionNumber: 1,
      confirmedRevisionNumber: isConfirm ? 1 : 0,
      instructionAt,
      pickupDeadline: cleanFields.pickupDeadline,
      createdAt: now,
      updatedAt: now,
    };

    const revision: TicketRevisionRecord = {
      revisionId: 'rev-0001',
      revisionNumber: 1,
      ticketId,
      shopId,
      spokenLanguage: input.spokenLanguage,
      translatedLanguage: input.translatedLanguage,
      originalTranscript: clampText(input.originalTranscript, 2000),
      translatedText: clampText(input.translatedText, 2000),
      instructionSummary: summary,
      fields: cleanFields,
      changes: [],
      missingFields,
      instructionAt,
      status: isConfirm
        ? 'Confirmed'
        : input.modeAction === 'awaiting'
          ? 'Awaiting confirmation'
          : 'Draft',
      ...(isConfirm ? { confirmedAt: now } : {}),
      createdAt: now,
    };

    const turns: ConversationTurnRecord[] = (input.turns ?? []).map((t, idx) => ({
      turnId: `turn-${String(idx + 1).padStart(4, '0')}`,
      ticketId,
      shopId,
      speaker: t.speaker,
      sourceLanguage: t.sourceLanguage,
      targetLanguage: t.targetLanguage,
      originalText: clampText(t.originalText, 2000),
      translatedText: clampText(t.translatedText, 2000),
      revisionNumber: 1,
      createdAt: t.createdAt || now,
    }));

    state.tickets[ticketId] = ticket;
    state.revisions[ticketId] = [revision];
    state.turns[ticketId] = turns;
    state.ticketOrigins = {
      ...(state.ticketOrigins ?? {}),
      [ticketId]: input.localOrigin ?? 'guest-created',
    };
    writePreviewState(state);

    return { ticket, revisions: [revision], turns };
  }

  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase services are not configured.');
  }

  const shopRef = doc(services.db, 'shops', shopId);
  try {
    return await runTransaction(services.db, async (tx) => {
      // Idempotency guard: if a deterministic clientTicketId already exists, return it without creating a duplicate
      if (safeClientTicketId) {
        const existingTicketRef = doc(
          services.db,
          'shops',
          shopId,
          'tickets',
          safeClientTicketId
        );
        const existingTicketSnap = await tx.get(existingTicketRef);
        if (existingTicketSnap.exists()) {
          const existingRevRef = doc(
            services.db,
            'shops',
            shopId,
            'tickets',
            safeClientTicketId,
            'revisions',
            'rev-0001'
          );
          const existingRevSnap = await tx.get(existingRevRef);
          return {
            ticket: existingTicketSnap.data() as TicketRecord,
            revisions: existingRevSnap.exists()
              ? [existingRevSnap.data() as TicketRevisionRecord]
              : [],
            turns: [],
          };
        }
      }

      const shopSnap = await tx.get(shopRef);
      if (!shopSnap.exists()) {
        throw new Error('Shop profile not initialized.');
      }
      const shopData = shopSnap.data() as ShopProfile;
      const seq = shopData.nextTicketSequence || 1;
      const ticketNumber = formatTicketNumber(seq);
      const ticketId = safeClientTicketId || ticketNumber.toLowerCase();

      const ticketRef = doc(services.db, 'shops', shopId, 'tickets', ticketId);
      const revRef = doc(services.db, 'shops', shopId, 'tickets', ticketId, 'revisions', 'rev-0001');

      const ticket: TicketRecord = {
        ticketId,
        shopId,
        ticketNumber,
        customerName: clampText(input.customerName, 100),
        customerReference: clampText(input.customerReference, 60),
        garment: cleanFields.garment || 'Garment pending',
        status: ticketStatus,
        ownerLanguage: input.ownerLanguage,
        customerLanguage: input.customerLanguage,
        latestInstructionSummary: summary,
        latestConfirmedInstruction: isConfirm ? summary : '',
        latestFields: cleanFields,
        latestRevisionNumber: 1,
        confirmedRevisionNumber: isConfirm ? 1 : 0,
        instructionAt,
        pickupDeadline: cleanFields.pickupDeadline,
        createdAt: now,
        updatedAt: now,
      };

      const revision: TicketRevisionRecord = {
        revisionId: 'rev-0001',
        revisionNumber: 1,
        ticketId,
        shopId,
        spokenLanguage: input.spokenLanguage,
        translatedLanguage: input.translatedLanguage,
        originalTranscript: clampText(input.originalTranscript, 2000),
        translatedText: clampText(input.translatedText, 2000),
        instructionSummary: summary,
        fields: cleanFields,
        changes: [],
        missingFields,
        instructionAt,
        status: isConfirm
          ? 'Confirmed'
          : input.modeAction === 'awaiting'
            ? 'Awaiting confirmation'
            : 'Draft',
        ...(isConfirm ? { confirmedAt: now } : {}),
        createdAt: now,
      };

      const turns: ConversationTurnRecord[] = (input.turns ?? []).map((t, idx) => ({
        turnId: `turn-${Date.now()}-${String(idx + 1).padStart(3, '0')}`,
        ticketId,
        shopId,
        speaker: t.speaker,
        sourceLanguage: t.sourceLanguage,
        targetLanguage: t.targetLanguage,
        originalText: clampText(t.originalText, 2000),
        translatedText: clampText(t.translatedText, 2000),
        revisionNumber: 1,
        createdAt: t.createdAt || now,
      }));

      tx.update(shopRef, {
        nextTicketSequence: seq + 1,
        updatedAt: now,
      });
      tx.set(ticketRef, ticket);
      tx.set(revRef, revision);

      for (const turn of turns) {
        const turnRef = doc(services.db, 'shops', shopId, 'tickets', ticketId, 'turns', turn.turnId);
        tx.set(turnRef, turn);
      }

      return { ticket, revisions: [revision], turns };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}/tickets`);
  }
}

export interface AddRevisionInput {
  customerName?: string;
  customerReference?: string;
  ownerLanguage: SupportedLanguage;
  customerLanguage: SupportedLanguage;
  spokenLanguage: SupportedLanguage;
  translatedLanguage: SupportedLanguage;
  originalTranscript: string;
  translatedText: string;
  fields: AlterationFields;
  instructionAt?: string;
  newTurns?: Array<{
    speaker: 'owner' | 'customer';
    sourceLanguage: SupportedLanguage;
    targetLanguage: SupportedLanguage;
    originalText: string;
    translatedText: string;
    createdAt?: string;
  }>;
}

export async function addTicketRevision(
  mode: StorageMode,
  shopId: string,
  ticketId: string,
  input: AddRevisionInput
): Promise<TicketDetail> {
  const now = new Date().toISOString();
  const instructionAt = input.instructionAt || now;
  const cleanFields = sanitizeAlterationFields(input.fields);
  const summary = buildInstructionSummary(cleanFields);
  const missingFields = detectMissingFields(cleanFields);

  if (mode === 'preview') {
    const state = readPreviewState();
    const existing = state.tickets[ticketId];
    if (!existing) throw new Error('Ticket not found.');
    validateAddRevisionAttempt(existing);

    const nextRevNumber = existing.latestRevisionNumber + 1;
    const revisionId = `rev-${String(nextRevNumber).padStart(4, '0')}`;
    const changes = computeFieldChanges(existing.latestFields, cleanFields);

    const newStatus: TicketStatus = 'Awaiting confirmation';

    const updatedTicket: TicketRecord = {
      ...existing,
      customerName:
        input.customerName !== undefined
          ? clampText(input.customerName, 100)
          : existing.customerName,
      customerReference:
        input.customerReference !== undefined
          ? clampText(input.customerReference, 60)
          : existing.customerReference,
      garment: cleanFields.garment || existing.garment,
      status: newStatus,
      ownerLanguage: input.ownerLanguage,
      customerLanguage: input.customerLanguage,
      latestInstructionSummary: summary,
      latestConfirmedInstruction: '',
      latestFields: cleanFields,
      latestRevisionNumber: nextRevNumber,
      confirmedRevisionNumber: 0,
      instructionAt,
      pickupDeadline: cleanFields.pickupDeadline,
      updatedAt: now,
    };

    const existingRevs = (state.revisions[ticketId] ?? []).map((rev) =>
      rev.status !== 'Superseded'
        ? { ...rev, status: 'Superseded' as const }
        : rev
    );

    const newRevision: TicketRevisionRecord = {
      revisionId,
      revisionNumber: nextRevNumber,
      ticketId,
      shopId,
      spokenLanguage: input.spokenLanguage,
      translatedLanguage: input.translatedLanguage,
      originalTranscript: clampText(input.originalTranscript, 2000),
      translatedText: clampText(input.translatedText, 2000),
      instructionSummary: summary,
      fields: cleanFields,
      changes,
      missingFields,
      instructionAt,
      status: 'Awaiting confirmation',
      createdAt: now,
    };

    const existingTurns = state.turns[ticketId] ?? [];
    const appendedTurns: ConversationTurnRecord[] = (input.newTurns ?? []).map((t, idx) => ({
      turnId: `turn-${String(existingTurns.length + idx + 1).padStart(4, '0')}`,
      ticketId,
      shopId,
      speaker: t.speaker,
      sourceLanguage: t.sourceLanguage,
      targetLanguage: t.targetLanguage,
      originalText: clampText(t.originalText, 2000),
      translatedText: clampText(t.translatedText, 2000),
      revisionNumber: nextRevNumber,
      createdAt: t.createdAt || now,
    }));

    state.tickets[ticketId] = updatedTicket;
    state.revisions[ticketId] = [newRevision, ...existingRevs];
    state.turns[ticketId] = [...existingTurns, ...appendedTurns];
    writePreviewState(state);

    return {
      ticket: updatedTicket,
      revisions: state.revisions[ticketId],
      turns: state.turns[ticketId],
    };
  }

  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase services are not configured.');
  }

  const ticketPath = `shops/${shopId}/tickets/${ticketId}`;
  const ticketRef = doc(services.db, 'shops', shopId, 'tickets', ticketId);

  try {
    await runTransaction(services.db, async (tx) => {
      const ticketSnap = await tx.get(ticketRef);
      if (!ticketSnap.exists()) {
        throw new Error('Ticket not found.');
      }
      const existing = ticketSnap.data() as TicketRecord;
      validateAddRevisionAttempt(existing);

      const nextRevNumber = existing.latestRevisionNumber + 1;
      const revisionId = `rev-${String(nextRevNumber).padStart(4, '0')}`;
      const changes = computeFieldChanges(existing.latestFields, cleanFields);
      const newStatus: TicketStatus = 'Awaiting confirmation';

      const prevRevId = `rev-${String(existing.latestRevisionNumber).padStart(4, '0')}`;
      const prevRevRef = doc(
        services.db,
        'shops',
        shopId,
        'tickets',
        ticketId,
        'revisions',
        prevRevId
      );
      const prevRevSnap = await tx.get(prevRevRef);

      const updatedTicket: TicketRecord = {
        ...existing,
        customerName:
          input.customerName !== undefined
            ? clampText(input.customerName, 100)
            : existing.customerName,
        customerReference:
          input.customerReference !== undefined
            ? clampText(input.customerReference, 60)
            : existing.customerReference,
        garment: cleanFields.garment || existing.garment,
        status: newStatus,
        ownerLanguage: input.ownerLanguage,
        customerLanguage: input.customerLanguage,
        latestInstructionSummary: summary,
        latestConfirmedInstruction: '',
        latestFields: cleanFields,
        latestRevisionNumber: nextRevNumber,
        confirmedRevisionNumber: 0,
        instructionAt,
        pickupDeadline: cleanFields.pickupDeadline,
        updatedAt: now,
      };

      const newRevision: TicketRevisionRecord = {
        revisionId,
        revisionNumber: nextRevNumber,
        ticketId,
        shopId,
        spokenLanguage: input.spokenLanguage,
        translatedLanguage: input.translatedLanguage,
        originalTranscript: clampText(input.originalTranscript, 2000),
        translatedText: clampText(input.translatedText, 2000),
        instructionSummary: summary,
        fields: cleanFields,
        changes,
        missingFields,
        instructionAt,
        status: 'Awaiting confirmation',
        createdAt: now,
      };

      tx.set(ticketRef, updatedTicket);

      if (prevRevSnap.exists()) {
        const prevRev = prevRevSnap.data() as TicketRevisionRecord;
        if (prevRev.status !== 'Superseded') {
          tx.set(prevRevRef, { ...prevRev, status: 'Superseded' });
        }
      }

      const newRevRef = doc(
        services.db,
        'shops',
        shopId,
        'tickets',
        ticketId,
        'revisions',
        revisionId
      );
      tx.set(newRevRef, newRevision);

      for (let i = 0; i < (input.newTurns ?? []).length; i += 1) {
        const t = input.newTurns?.[i];
        if (!t) continue;
        const turnId = `turn-${Date.now()}-${String(i + 1).padStart(3, '0')}`;
        const turnRef = doc(services.db, 'shops', shopId, 'tickets', ticketId, 'turns', turnId);
        const turnDoc: ConversationTurnRecord = {
          turnId,
          ticketId,
          shopId,
          speaker: t.speaker,
          sourceLanguage: t.sourceLanguage,
          targetLanguage: t.targetLanguage,
          originalText: clampText(t.originalText, 2000),
          translatedText: clampText(t.translatedText, 2000),
          revisionNumber: nextRevNumber,
          createdAt: t.createdAt || now,
        };
        tx.set(turnRef, turnDoc);
      }
    });

    const detail = await getTicketDetail(mode, shopId, ticketId);
    if (!detail) throw new Error('Ticket could not be reloaded.');
    return detail;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ticketPath);
  }
}

export async function confirmTicketRevision(
  mode: StorageMode,
  shopId: string,
  ticketId: string,
  expectedRevisionNumber: number
): Promise<TicketDetail> {
  const now = new Date().toISOString();

  if (mode === 'preview') {
    const state = readPreviewState();
    const existing = state.tickets[ticketId];
    if (!existing) throw new Error('Ticket not found.');

    validateConfirmationAttempt(existing, expectedRevisionNumber);

    const revisions = state.revisions[ticketId] ?? [];
    const targetRev = revisions.find((r) => r.revisionNumber === expectedRevisionNumber);
    if (!targetRev) {
      throw new Error(`Revision #${expectedRevisionNumber} not found.`);
    }

    const updatedTicket: TicketRecord = {
      ...existing,
      status: 'Ready for work',
      confirmedRevisionNumber: expectedRevisionNumber,
      latestConfirmedInstruction: targetRev.instructionSummary,
      instructionAt: targetRev.instructionAt,
      pickupDeadline: targetRev.fields.pickupDeadline,
      updatedAt: now,
    };

    const updatedRevs = revisions.map((rev) =>
      rev.revisionNumber === expectedRevisionNumber
        ? { ...rev, status: 'Confirmed' as const, confirmedAt: now }
        : rev
    );

    state.tickets[ticketId] = updatedTicket;
    state.revisions[ticketId] = updatedRevs;
    writePreviewState(state);

    return {
      ticket: updatedTicket,
      revisions: updatedRevs,
      turns: state.turns[ticketId] ?? [],
    };
  }

  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase services are not configured.');
  }

  const ticketPath = `shops/${shopId}/tickets/${ticketId}`;
  const ticketRef = doc(services.db, 'shops', shopId, 'tickets', ticketId);

  try {
    await runTransaction(services.db, async (tx) => {
      const ticketSnap = await tx.get(ticketRef);
      if (!ticketSnap.exists()) {
        throw new Error('Ticket not found.');
      }
      const existing = ticketSnap.data() as TicketRecord;

      validateConfirmationAttempt(existing, expectedRevisionNumber);

      const revId = `rev-${String(expectedRevisionNumber).padStart(4, '0')}`;
      const revRef = doc(services.db, 'shops', shopId, 'tickets', ticketId, 'revisions', revId);
      const revSnap = await tx.get(revRef);
      if (!revSnap.exists()) {
        throw new Error(`Revision #${expectedRevisionNumber} not found.`);
      }
      const targetRev = revSnap.data() as TicketRevisionRecord;

      const updatedTicket: TicketRecord = {
        ...existing,
        status: 'Ready for work',
        confirmedRevisionNumber: expectedRevisionNumber,
        latestConfirmedInstruction: targetRev.instructionSummary,
        instructionAt: targetRev.instructionAt,
        pickupDeadline: targetRev.fields.pickupDeadline,
        updatedAt: now,
      };

      const updatedRev: TicketRevisionRecord = {
        ...targetRev,
        status: 'Confirmed',
        confirmedAt: now,
      };

      tx.set(ticketRef, updatedTicket);
      tx.set(revRef, updatedRev);
    });

    const detail = await getTicketDetail(mode, shopId, ticketId);
    if (!detail) throw new Error('Ticket could not be reloaded.');
    return detail;
  } catch (error) {
    if (error instanceof Error && error.name === 'StaleRevisionError') {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, ticketPath);
  }
}

export async function markTicketCompleted(
  mode: StorageMode,
  shopId: string,
  ticketId: string
): Promise<TicketRecord> {
  const now = new Date().toISOString();

  if (mode === 'preview') {
    const state = readPreviewState();
    const existing = state.tickets[ticketId];
    if (!existing) throw new Error('Ticket not found.');
    validateMarkCompletedAttempt(existing);
    const updated: TicketRecord = {
      ...existing,
      status: 'Completed',
      updatedAt: now,
    };
    state.tickets[ticketId] = updated;
    writePreviewState(state);
    return updated;
  }

  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase services are not configured.');
  }

  const ticketPath = `shops/${shopId}/tickets/${ticketId}`;
  const ticketRef = doc(services.db, 'shops', shopId, 'tickets', ticketId);
  try {
    return await runTransaction(services.db, async (tx) => {
      const snap = await tx.get(ticketRef);
      if (!snap.exists()) throw new Error('Ticket not found.');
      const existing = snap.data() as TicketRecord;
      validateMarkCompletedAttempt(existing);
      const updated: TicketRecord = {
        ...existing,
        status: 'Completed',
        updatedAt: now,
      };
      tx.set(ticketRef, updated);
      return updated;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ticketPath);
  }
}

export async function reopenTicket(
  mode: StorageMode,
  shopId: string,
  ticketId: string
): Promise<TicketRecord> {
  const now = new Date().toISOString();

  if (mode === 'preview') {
    const state = readPreviewState();
    const existing = state.tickets[ticketId];
    if (!existing) throw new Error('Ticket not found.');
    const updated = buildReopenedTicket(existing, now);
    state.tickets[ticketId] = updated;
    writePreviewState(state);
    return updated;
  }

  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase services are not configured.');
  const ticketPath = `shops/${shopId}/tickets/${ticketId}`;
  const ticketRef = doc(services.db, 'shops', shopId, 'tickets', ticketId);
  try {
    return await runTransaction(services.db, async (tx) => {
      const snap = await tx.get(ticketRef);
      if (!snap.exists()) throw new Error('Ticket not found.');
      const updated = buildReopenedTicket(snap.data() as TicketRecord, now);
      tx.set(ticketRef, updated);
      return updated;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ticketPath);
  }
}

/** Permanently removes a ticket with its revisions, conversation turns, and assistant chat history. */
export async function deleteTicket(
  mode: StorageMode,
  shopId: string,
  ticketId: string
): Promise<void> {
  if (mode === 'preview') {
    const state = readPreviewState();
    if (!state.tickets[ticketId]) throw new Error('Ticket not found.');
    delete state.tickets[ticketId];
    delete state.revisions[ticketId];
    delete state.turns[ticketId];
    if (state.ticketOrigins) {
      delete state.ticketOrigins[ticketId];
    }
    writePreviewState(state);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(`btc_luna_guest_chat_v1:${shopId}:${ticketId}`);
      } catch {
        // Ignore storage removal errors
      }
    }
    return;
  }

  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase services are not configured.');
  const ticketPath = `shops/${shopId}/tickets/${ticketId}`;
  try {
    const [revSnap, turnSnap, chatSnap] = await Promise.all([
      getDocs(collection(services.db, 'shops', shopId, 'tickets', ticketId, 'revisions')),
      getDocs(collection(services.db, 'shops', shopId, 'tickets', ticketId, 'turns')),
      getDocs(collection(services.db, 'shops', shopId, 'tickets', ticketId, 'assistantMessages')),
    ]);
    const refsToDelete = [
      ...revSnap.docs.map((d) => d.ref),
      ...turnSnap.docs.map((d) => d.ref),
      ...chatSnap.docs.map((d) => d.ref),
      doc(services.db, 'shops', shopId, 'tickets', ticketId),
    ];
    const MAX_BATCH_DELETES = 450;
    for (let i = 0; i < refsToDelete.length; i += MAX_BATCH_DELETES) {
      const chunk = refsToDelete.slice(i, i + MAX_BATCH_DELETES);
      const batch = writeBatch(services.db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(`btc_luna_owner_chat_v1:${shopId}:${ticketId}`);
      } catch {
        // Ignore storage removal errors
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, ticketPath);
  }
}

function classifyGuestTicketOrigin(
  state: PreviewStoreState,
  ticket: TicketRecord
): GuestTicketOrigin {
  if (ticket.ticketId === SEEDED_DEMO_TICKET_ID) {
    return 'seeded-demo';
  }
  const explicit = state.ticketOrigins?.[ticket.ticketId];
  if (explicit === 'seeded-demo' || explicit === 'guest-sample' || explicit === 'guest-created') {
    return explicit;
  }
  const notes = ticket.latestFields?.notes || '';
  if (/fictional guest demo sample/i.test(notes) || notes === 'Preview sample ticket') {
    return 'guest-sample';
  }
  return 'guest-created';
}

/**
 * Inspects local browser guest storage without seeding or touching Firebase.
 * Separates user-created guest tickets from seeded/sample fixtures and tracks per-UID import deduplication.
 */
export function getGuestImportInventory(
  destinationUid?: string | null
): GuestImportInventory {
  const empty: GuestImportInventory = {
    eligible: [],
    excludedSamples: [],
    alreadyImported: [],
  };
  const state = readExistingPreviewStateWithoutSeeding();
  if (!state) return empty;

  const uidKey = destinationUid?.trim() || '';
  const importedMap = uidKey ? (state.importedByUid?.[uidKey] ?? {}) : {};

  const sortedTickets = Object.values(state.tickets).sort((a, b) =>
    (a.createdAt || '').localeCompare(b.createdAt || '')
  );

  for (const ticket of sortedTickets) {
    const origin = classifyGuestTicketOrigin(state, ticket);
    if (origin === 'seeded-demo') {
      empty.excludedSamples.push({
        sourceTicketId: ticket.ticketId,
        ticketNumber: ticket.ticketNumber,
        garment: ticket.garment || 'Garment pending',
        origin: 'seeded-demo',
        reason: 'Built-in demo sample ticket',
      });
      continue;
    }
    if (origin === 'guest-sample') {
      empty.excludedSamples.push({
        sourceTicketId: ticket.ticketId,
        ticketNumber: ticket.ticketNumber,
        garment: ticket.garment || 'Garment pending',
        origin: 'guest-sample',
        reason: 'Loaded from guest demo sample',
      });
      continue;
    }

    const syncedMeta = importedMap[ticket.ticketId];
    if (syncedMeta) {
      empty.alreadyImported.push({
        sourceTicketId: ticket.ticketId,
        ticketNumber: ticket.ticketNumber,
        garment: ticket.garment || 'Garment pending',
        cloudTicketId: syncedMeta.cloudTicketId,
        cloudTicketNumber: syncedMeta.cloudTicketNumber,
        importedAt: syncedMeta.importedAt,
      });
      continue;
    }

    const revisions = [...(state.revisions[ticket.ticketId] ?? [])].sort(
      (a, b) => b.revisionNumber - a.revisionNumber
    );
    const turns = [...(state.turns[ticket.ticketId] ?? [])].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );

    empty.eligible.push({
      sourceTicketId: ticket.ticketId,
      ticketNumber: ticket.ticketNumber,
      garment: ticket.garment || 'Garment pending',
      status: ticket.status,
      latestRevisionNumber: ticket.latestRevisionNumber,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      detail: { ticket, revisions, turns },
    });
  }

  return empty;
}

export function recordGuestTicketImported(
  destinationUid: string,
  sourceTicketId: string,
  meta: ImportedTicketRecordMeta
): void {
  const uidKey = destinationUid.trim();
  if (!uidKey) return;
  const state = readExistingPreviewStateWithoutSeeding();
  if (!state) return;

  const currentUidMap = state.importedByUid?.[uidKey] ?? {};
  state.importedByUid = {
    ...(state.importedByUid ?? {}),
    [uidKey]: {
      ...currentUidMap,
      [sourceTicketId]: meta,
    },
  };
  writePreviewState(state);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('btc:guest-inventory-changed'));
  }
}

/**
 * Re-keys a local guest ticket bundle to a destination cloud shop while emitting
 * strictly Firestore-rules-compliant ticket, revision, and turn documents.
 */
export function buildRemappedCloudBundle(
  detail: TicketDetail,
  destinationUid: string,
  cloudTicketId: string,
  cloudTicketNumber: string
): TicketDetail {
  const remapped = remapGuestTicket(detail, cloudTicketId, cloudTicketNumber, destinationUid);
  const t = remapped.ticket;
  const now = new Date().toISOString();

  const ownerLanguage: SupportedLanguage = t.ownerLanguage === 'ta' ? 'ta' : 'en';
  const customerLanguage: SupportedLanguage = t.customerLanguage === 'en' ? 'en' : 'ta';
  const createdAt = clampText(t.createdAt, 64) || now;
  const updatedAt = clampText(t.updatedAt, 64) || createdAt;
  const instructionAt = clampText(t.instructionAt, 64) || updatedAt;
  const cleanLatestFields = sanitizeAlterationFields(t.latestFields);
  const latestInstructionSummary =
    clampText(t.latestInstructionSummary, 600) || buildInstructionSummary(cleanLatestFields);

  const seenRevNumbers = new Set<number>();
  const cleanRevisions: TicketRevisionRecord[] = [];
  for (const r of remapped.revisions) {
    const rawNum = Math.floor(Number(r.revisionNumber));
    const revNum = Number.isFinite(rawNum)
      ? Math.max(1, Math.min(1000, rawNum))
      : cleanRevisions.length + 1;
    if (seenRevNumbers.has(revNum)) continue;
    seenRevNumbers.add(revNum);

    const revFields = sanitizeAlterationFields(r.fields);
    const revStatus: TicketRevisionRecord['status'] =
      r.status === 'Draft' ||
      r.status === 'Awaiting confirmation' ||
      r.status === 'Confirmed' ||
      r.status === 'Superseded'
        ? r.status
        : 'Draft';
    const revConfirmedAt = clampText(r.confirmedAt, 64);

    cleanRevisions.push({
      revisionId: `rev-${String(revNum).padStart(4, '0')}`,
      revisionNumber: revNum,
      ticketId: cloudTicketId,
      shopId: destinationUid,
      spokenLanguage: r.spokenLanguage === 'ta' ? 'ta' : 'en',
      translatedLanguage: r.translatedLanguage === 'ta' ? 'ta' : 'en',
      originalTranscript: clampText(r.originalTranscript, 2000),
      translatedText: clampText(r.translatedText, 2000),
      instructionSummary: clampText(r.instructionSummary, 600) || buildInstructionSummary(revFields),
      fields: revFields,
      changes: Array.isArray(r.changes) ? r.changes.slice(0, 16) : [],
      missingFields: Array.isArray(r.missingFields)
        ? r.missingFields.map((f) => clampText(f, 60)).filter(Boolean).slice(0, 12)
        : [],
      instructionAt: clampText(r.instructionAt, 64) || instructionAt,
      status: revStatus,
      ...(revConfirmedAt ? { confirmedAt: revConfirmedAt } : {}),
      createdAt: clampText(r.createdAt, 64) || createdAt,
    });
  }

  const maxRevFromList = cleanRevisions.reduce(
    (max, r) => (r.revisionNumber > max ? r.revisionNumber : max),
    0
  );
  const rawLatestRev = Math.floor(Number(t.latestRevisionNumber));
  const latestRevisionNumber = Math.max(
    1,
    Math.min(1000, Math.max(Number.isFinite(rawLatestRev) ? rawLatestRev : 1, maxRevFromList))
  );
  const rawConfirmedRev = Math.floor(Number(t.confirmedRevisionNumber));
  const clampedConfirmedRev = Number.isFinite(rawConfirmedRev)
    ? Math.max(0, Math.min(latestRevisionNumber, rawConfirmedRev))
    : 0;

  const validPriorCancelStatus: CancellableTicketStatus | null =
    t.status === 'Cancelled' &&
    t.cancelledFromStatus &&
    isCancellableTicketStatus(t.cancelledFromStatus)
      ? t.cancelledFromStatus
      : null;

  const baseStatus: TicketStatus =
    t.status === 'Cancelled' && validPriorCancelStatus
      ? 'Cancelled'
      : t.status === 'Draft' ||
          t.status === 'Awaiting confirmation' ||
          t.status === 'Ready for work' ||
          t.status === 'Completed'
        ? t.status
        : 'Draft';

  const status: TicketStatus =
    (baseStatus === 'Ready for work' || baseStatus === 'Completed') &&
    clampedConfirmedRev !== latestRevisionNumber
      ? 'Awaiting confirmation'
      : baseStatus;
  const confirmedRevisionNumber =
    status === 'Ready for work' || status === 'Completed'
      ? latestRevisionNumber
      : clampedConfirmedRev;

  const cancelledFromStatusForCloud: CancellableTicketStatus | undefined =
    status === 'Cancelled' && validPriorCancelStatus
      ? validPriorCancelStatus === 'Ready for work' &&
        confirmedRevisionNumber !== latestRevisionNumber
        ? 'Awaiting confirmation'
        : validPriorCancelStatus
      : undefined;
  const cancelledAtForCloud =
    status === 'Cancelled' ? clampText(t.cancelledAt, 64) || updatedAt : undefined;
  const cancelReasonForCloud =
    status === 'Cancelled' && t.cancelReason ? clampText(t.cancelReason, 240) : undefined;

  const cleanTicket: TicketRecord = {
    ticketId: cloudTicketId,
    shopId: destinationUid,
    ticketNumber: cloudTicketNumber,
    customerName: clampText(t.customerName, 100),
    customerReference: clampText(t.customerReference, 60),
    garment: clampText(t.garment, 100) || 'Garment pending',
    status,
    ownerLanguage,
    customerLanguage,
    latestInstructionSummary,
    latestConfirmedInstruction:
      confirmedRevisionNumber > 0
        ? clampText(t.latestConfirmedInstruction, 600) || latestInstructionSummary
        : clampText(t.latestConfirmedInstruction, 600),
    latestFields: cleanLatestFields,
    latestRevisionNumber,
    confirmedRevisionNumber,
    instructionAt,
    pickupDeadline: clampText(t.pickupDeadline, 64),
    createdAt,
    updatedAt,
    ...(cancelledAtForCloud ? { cancelledAt: cancelledAtForCloud } : {}),
    ...(cancelledFromStatusForCloud ? { cancelledFromStatus: cancelledFromStatusForCloud } : {}),
    ...(cancelReasonForCloud ? { cancelReason: cancelReasonForCloud } : {}),
  };

  if (cleanRevisions.length === 0) {
    cleanRevisions.push({
      revisionId: `rev-${String(latestRevisionNumber).padStart(4, '0')}`,
      revisionNumber: latestRevisionNumber,
      ticketId: cloudTicketId,
      shopId: destinationUid,
      spokenLanguage: customerLanguage,
      translatedLanguage: ownerLanguage,
      originalTranscript: latestInstructionSummary,
      translatedText: latestInstructionSummary,
      instructionSummary: latestInstructionSummary,
      fields: cleanLatestFields,
      changes: [],
      missingFields: detectMissingFields(cleanLatestFields),
      instructionAt,
      status:
        status === 'Ready for work' || status === 'Completed'
          ? 'Confirmed'
          : status === 'Awaiting confirmation'
            ? 'Awaiting confirmation'
            : 'Draft',
      ...(status === 'Ready for work' || status === 'Completed' ? { confirmedAt: updatedAt } : {}),
      createdAt,
    });
  }

  const seenTurnIds = new Set<string>();
  const cleanTurns: ConversationTurnRecord[] = remapped.turns.map((turn, idx) => {
    const candidateId =
      turn.turnId && /^[a-zA-Z0-9_-]{1,128}$/.test(turn.turnId)
        ? turn.turnId
        : `turn-${String(idx + 1).padStart(4, '0')}`;
    const turnId = seenTurnIds.has(candidateId)
      ? `turn-${String(idx + 1).padStart(4, '0')}-${seenTurnIds.size + 1}`
      : candidateId;
    seenTurnIds.add(turnId);

    const rawTurnRev = Math.floor(Number(turn.revisionNumber));
    const turnRev = Number.isFinite(rawTurnRev)
      ? Math.max(1, Math.min(1000, rawTurnRev))
      : 1;

    return {
      turnId,
      ticketId: cloudTicketId,
      shopId: destinationUid,
      speaker: turn.speaker === 'owner' ? 'owner' : 'customer',
      sourceLanguage: turn.sourceLanguage === 'ta' ? 'ta' : 'en',
      targetLanguage: turn.targetLanguage === 'ta' ? 'ta' : 'en',
      originalText: clampText(turn.originalText, 2000),
      translatedText: clampText(turn.translatedText, 2000),
      revisionNumber: turnRev,
      createdAt: clampText(turn.createdAt, 64) || createdAt,
    };
  });

  return {
    ticket: cleanTicket,
    revisions: cleanRevisions,
    turns: cleanTurns,
  };
}

const inFlightGuestImportByUid = new Map<string, Promise<unknown>>();

async function withGuestImportLock<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightGuestImportByUid.get(uid);
  const run = (existing ? existing.catch(() => undefined) : Promise.resolve()).then(fn);
  const tracked = run.finally(() => {
    if (inFlightGuestImportByUid.get(uid) === tracked) {
      inFlightGuestImportByUid.delete(uid);
    }
  });
  inFlightGuestImportByUid.set(uid, tracked);
  return tracked;
}

/**
 * Copies eligible guest-created local tickets into the signed-in user's Firestore shop.
 * Uses deterministic per-UID cloud ticket IDs for idempotency/deduplication across retries,
 * retains local guest tickets in the browser, and aborts cleanly if auth state changes mid-import.
 */
export async function importGuestTicketsToCloud(
  input: ImportGuestTicketsInput
): Promise<GuestImportSummary> {
  const destinationUid = input.destinationUid.trim();
  if (!destinationUid) {
    throw new Error('A signed-in shop account is required to import guest tickets.');
  }

  return withGuestImportLock(destinationUid, async () => {
    const services = getFirebaseServices();
    if (!services) {
      throw new Error('Firebase services are not configured.');
    }

    const inventory = getGuestImportInventory(destinationUid);
    const summary: GuestImportSummary = {
      destinationUid,
      imported: [],
      alreadyImported: [],
      failed: [],
      excludedCount: inventory.excludedSamples.length,
    };

  const requestedSet = input.sourceTicketIds ? new Set(input.sourceTicketIds) : null;
  if (requestedSet) {
    for (const already of inventory.alreadyImported) {
      if (requestedSet.has(already.sourceTicketId)) {
        summary.alreadyImported.push({
          sourceTicketId: already.sourceTicketId,
          sourceTicketNumber: already.ticketNumber,
          garment: already.garment,
          status: 'already-imported',
          cloudTicketId: already.cloudTicketId,
          cloudTicketNumber: already.cloudTicketNumber,
        });
      }
    }
  }

  const candidates = requestedSet
    ? inventory.eligible.filter((item) => requestedSet.has(item.sourceTicketId))
    : inventory.eligible;

  const db = services.db;
  const shopRef = doc(db, 'shops', destinationUid);
  let done = 0;

  for (const candidate of candidates) {
    if (input.getCurrentUid && input.getCurrentUid() !== destinationUid) {
      summary.abortedReason =
        'Sign-in session changed before all tickets were imported. Remaining guest tickets are still safely stored in this browser.';
      break;
    }

    const validation = validateTicketBundleForCloudImport(candidate.detail);
    if (!validation.ok) {
      summary.failed.push({
        sourceTicketId: candidate.sourceTicketId,
        sourceTicketNumber: candidate.ticketNumber,
        garment: candidate.garment,
        status: 'failed',
        error: validation.reason,
      });
      done += 1;
      input.onProgress?.(done, candidates.length);
      continue;
    }

    const cloudTicketId = buildImportedCloudTicketId(destinationUid, candidate.sourceTicketId);
    const ticketRef = doc(db, 'shops', destinationUid, 'tickets', cloudTicketId);

    try {
      const outcome = await runTransaction(db, async (tx) => {
        const existingSnap = await tx.get(ticketRef);
        if (existingSnap.exists()) {
          const existingTicket = existingSnap.data() as TicketRecord;
          return {
            kind: 'already-imported' as const,
            cloudTicketId,
            cloudTicketNumber: existingTicket.ticketNumber,
          };
        }

        const shopSnap = await tx.get(shopRef);
        if (!shopSnap.exists()) {
          throw new Error('Shop profile not initialized.');
        }
        const shopData = shopSnap.data() as ShopProfile;
        const seq = shopData.nextTicketSequence || 1;
        const cloudTicketNumber = formatTicketNumber(seq);
        const now = new Date().toISOString();

        const bundle = buildRemappedCloudBundle(
          candidate.detail,
          destinationUid,
          cloudTicketId,
          cloudTicketNumber
        );

        tx.update(shopRef, {
          nextTicketSequence: seq + 1,
          updatedAt: now,
        });
        tx.set(ticketRef, bundle.ticket);
        for (const rev of bundle.revisions) {
          tx.set(
            doc(db, 'shops', destinationUid, 'tickets', cloudTicketId, 'revisions', rev.revisionId),
            rev
          );
        }
        for (const turn of bundle.turns) {
          tx.set(
            doc(db, 'shops', destinationUid, 'tickets', cloudTicketId, 'turns', turn.turnId),
            turn
          );
        }

        return {
          kind: 'imported' as const,
          cloudTicketId,
          cloudTicketNumber,
        };
      });

      recordGuestTicketImported(destinationUid, candidate.sourceTicketId, {
        cloudTicketId: outcome.cloudTicketId,
        cloudTicketNumber: outcome.cloudTicketNumber,
        importedAt: new Date().toISOString(),
      });

      if (outcome.kind === 'already-imported') {
        summary.alreadyImported.push({
          sourceTicketId: candidate.sourceTicketId,
          sourceTicketNumber: candidate.ticketNumber,
          garment: candidate.garment,
          status: 'already-imported',
          cloudTicketId: outcome.cloudTicketId,
          cloudTicketNumber: outcome.cloudTicketNumber,
        });
      } else {
        summary.imported.push({
          sourceTicketId: candidate.sourceTicketId,
          sourceTicketNumber: candidate.ticketNumber,
          garment: candidate.garment,
          status: 'imported',
          cloudTicketId: outcome.cloudTicketId,
          cloudTicketNumber: outcome.cloudTicketNumber,
        });
      }
    } catch (err) {
      summary.failed.push({
        sourceTicketId: candidate.sourceTicketId,
        sourceTicketNumber: candidate.ticketNumber,
        garment: candidate.garment,
        status: 'failed',
        error:
          err instanceof Error
            ? err.message
            : 'Unable to copy this ticket right now.',
      });
    }

    done += 1;
    input.onProgress?.(done, candidates.length);
  }

  return summary;
  });
}

/** Tickets the visitor created in Guest mode (the built-in sample and demo samples are excluded). */
export function listGuestCreatedTickets(destinationUid?: string | null): TicketDetail[] {
  const state = readExistingPreviewStateWithoutSeeding();
  if (!state) return [];
  const uidKey = destinationUid?.trim() || '';
  const importedMap = uidKey ? (state.importedByUid?.[uidKey] ?? {}) : {};
  return Object.values(state.tickets)
    .filter((t) => classifyGuestTicketOrigin(state, t) === 'guest-created')
    .filter((t) => !importedMap[t.ticketId])
    .map((ticket) => ({
      ticket,
      revisions: state.revisions[ticket.ticketId] ?? [],
      turns: state.turns[ticket.ticketId] ?? [],
    }));
}

function removeGuestTicket(ticketId: string): void {
  const state = readPreviewState();
  delete state.tickets[ticketId];
  delete state.revisions[ticketId];
  delete state.turns[ticketId];
  if (state.ticketOrigins) {
    delete state.ticketOrigins[ticketId];
  }
  writePreviewState(state);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(`btc_luna_guest_chat_v1:preview-shop-owner:${ticketId}`);
    } catch {
      // Ignore storage access errors
    }
    window.dispatchEvent(new CustomEvent('btc:guest-inventory-changed'));
  }
}

/**
 * Copy every guest-created ticket into the signed-in shop with a fresh ticket number.
 * Each ticket moves in its own transaction with a deterministic collision-free cloud ID
 * and sanitized rules-compliant payload, and is removed from the browser right after,
 * so a failed run can be retried without creating duplicates.
 */
export async function migrateGuestTicketsToShop(
  shopId: string
): Promise<{ moved: number; failed: number }> {
  return withGuestImportLock(shopId, async () => {
    const pending = listGuestCreatedTickets(shopId);
    if (pending.length === 0) return { moved: 0, failed: 0 };
    const services = getFirebaseServices();
    if (!services) throw new Error('Firebase services are not configured.');

    const currentUser = services.auth.currentUser;
    if (!currentUser || currentUser.uid !== shopId) {
      return { moved: 0, failed: pending.length };
    }
    await currentUser.getIdToken();

    const db = services.db;
    const shopRef = doc(db, 'shops', shopId);
    let moved = 0;
    let failed = 0;

    const ordered = [...pending].sort((a, b) =>
      (a.ticket.createdAt || '').localeCompare(b.ticket.createdAt || '')
    );
    for (const detail of ordered) {
      const cloudTicketId = buildImportedCloudTicketId(shopId, detail.ticket.ticketId);
      const ticketRef = doc(db, 'shops', shopId, 'tickets', cloudTicketId);
      try {
        await runTransaction(db, async (tx) => {
          const existingSnap = await tx.get(ticketRef);
          if (existingSnap.exists()) {
            // Already migrated on a previous attempt before browser cleanup completed
            return;
          }
          const shopSnap = await tx.get(shopRef);
          if (!shopSnap.exists()) throw new Error('Shop profile not initialized.');
          const shopData = shopSnap.data() as ShopProfile;
          const seq = shopData.nextTicketSequence || 1;
          const ticketNumber = formatTicketNumber(seq);
          const next = buildRemappedCloudBundle(detail, shopId, cloudTicketId, ticketNumber);
          const now = new Date().toISOString();
          tx.update(shopRef, { nextTicketSequence: seq + 1, updatedAt: now });
          tx.set(ticketRef, next.ticket);
          for (const rev of next.revisions) {
            tx.set(
              doc(db, 'shops', shopId, 'tickets', cloudTicketId, 'revisions', rev.revisionId),
              rev
            );
          }
          for (const turn of next.turns) {
            tx.set(
              doc(db, 'shops', shopId, 'tickets', cloudTicketId, 'turns', turn.turnId),
              turn
            );
          }
        });
        removeGuestTicket(detail.ticket.ticketId);
        moved += 1;
      } catch (err) {
        console.error('Guest ticket migration failed', err);
        failed += 1;
      }
    }
    return { moved, failed };
  });
}
