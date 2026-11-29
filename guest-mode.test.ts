import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  clearGuestSessionFlag,
  createGuestDemoSampleDraft,
  GUEST_DEMO_SHOP_ID,
  GUEST_SESSION_STORAGE_KEY,
  isGuestSessionFlagSet,
  setGuestSessionFlag,
} from './lib/guest-session.ts';
import { MESSAGES_EN } from './lib/i18n/messages-en.ts';
import type { TicketRecord } from './lib/types.ts';

interface ResolveHookContext {
  parentURL?: string;
}
interface ResolveHookOutput {
  url: string;
  shortCircuit?: boolean;
}
interface LoadHookOutput {
  format?: string;
  source?: string | ArrayBuffer | Uint8Array;
  shortCircuit?: boolean;
}
interface ModuleHooks {
  resolve?: (
    specifier: string,
    context: ResolveHookContext,
    nextResolve: (specifier: string, context?: ResolveHookContext) => ResolveHookOutput
  ) => ResolveHookOutput;
  load?: (
    url: string,
    context: Record<string, unknown>,
    nextLoad: (url: string, context?: Record<string, unknown>) => LoadHookOutput
  ) => LoadHookOutput;
}

const registerHooks = (
  nodeModule as typeof nodeModule & { registerHooks: (hooks: ModuleHooks) => void }
).registerHooks;

const ROOT = process.cwd();

function readProjectFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

// Register a minimal ESM resolve/load hook so we can execute the real lib/ticket-store.ts
// preview-mode functions under Node while proving Firebase is NEVER invoked in guest mode.
const FIREBASE_STUB_URL = 'virtual:btc-firebase-forbidden-stub';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './firebase' && context.parentURL?.endsWith('/lib/ticket-store.ts')) {
      return { url: FIREBASE_STUB_URL, shortCircuit: true };
    }
    if (specifier === './types' && context.parentURL?.includes('/lib/')) {
      return {
        url: pathToFileURL(path.join(ROOT, 'lib', 'types.ts')).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === FIREBASE_STUB_URL) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export const OperationType = { CREATE: 'create', UPDATE: 'update', DELETE: 'delete', LIST: 'list', GET: 'get', WRITE: 'write' };
          export function getFirebaseServices() {
            throw new Error('SECURITY VIOLATION: Guest preview mode attempted to access Firebase services');
          }
          export function handleFirestoreError(err) {
            throw new Error('SECURITY VIOLATION: Guest preview mode invoked Firestore error handler: ' + String(err));
          }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const ticketStore = await import('./lib/ticket-store.ts');

function installMockBrowserStorage(): {
  store: Map<string, string>;
  restore: () => void;
} {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };

  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: mockLocalStorage,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  return {
    store,
    restore() {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    },
  };
}

test('guest session flag stores only a non-sensitive boolean marker and clears cleanly', () => {
  const env = installMockBrowserStorage();
  try {
    assert.equal(isGuestSessionFlagSet(), false);
    setGuestSessionFlag();
    assert.equal(isGuestSessionFlagSet(), true);
    assert.equal(env.store.get(GUEST_SESSION_STORAGE_KEY), '1');

    clearGuestSessionFlag();
    assert.equal(isGuestSessionFlagSet(), false);
    assert.equal(env.store.has(GUEST_SESSION_STORAGE_KEY), false);
  } finally {
    env.restore();
  }
});

test('local preview guest workspace supports full ticket flow with zero Firebase calls and persists across simulated refresh', async () => {
  const env = installMockBrowserStorage();
  try {
    // 1. Enter guest mode and verify seeded fictional demo shop + demo ticket
    setGuestSessionFlag();
    const shop = await ticketStore.ensureShopProfile('preview', { uid: GUEST_DEMO_SHOP_ID });
    assert.equal(shop.shopCode, 'BTC-SHOP-DEMO');
    assert.equal(shop.shopName, 'Kaveri Bespoke Tailors');

    const observedQueues: TicketRecord[][] = [];
    const unsubscribe = ticketStore.subscribeTickets(
      'preview',
      shop.shopId,
      (rows) => observedQueues.push(rows),
      (err) => {
        throw err;
      }
    );

    assert.equal(observedQueues.length >= 1, true);
    assert.equal(observedQueues[0].length, 1);
    assert.equal(observedQueues[0][0].ticketNumber, 'BTC-0017');

    // 2. Create a new manual ticket as awaiting confirmation
    const createdAwaiting = await ticketStore.createTicketWithRevision('preview', shop.shopId, {
      clientTicketId: 'tkt-guest-manual-1',
      customerName: '',
      customerReference: 'Demo walk-in #99',
      ownerLanguage: 'en',
      customerLanguage: 'en',
      spokenLanguage: 'en',
      translatedLanguage: 'en',
      originalTranscript: 'Linen shirt · Taper waist · 1 inch · Side seam stitch',
      translatedText: 'Linen shirt · Taper waist · 1 inch · Side seam stitch',
      fields: {
        garment: 'Linen shirt',
        alteration: 'Taper waist',
        measurement: '1',
        unit: 'inch',
        method: 'Side seam stitch',
        pickupDeadline: '',
        preservedPhrases: [],
        notes: 'Fictional guest demo manual entry',
      },
      modeAction: 'awaiting',
    });

    assert.equal(createdAwaiting.ticket.ticketId, 'tkt-guest-manual-1');
    assert.equal(createdAwaiting.ticket.status, 'Awaiting confirmation');
    assert.equal(createdAwaiting.ticket.ticketNumber, 'BTC-0018');

    // 3. Confirm revision, add a correction, confirm again, and mark completed
    const confirmed = await ticketStore.confirmTicketRevision(
      'preview',
      shop.shopId,
      createdAwaiting.ticket.ticketId,
      1
    );
    assert.equal(confirmed.ticket.status, 'Ready for work');
    assert.equal(confirmed.ticket.confirmedRevisionNumber, 1);

    const corrected = await ticketStore.addTicketRevision(
      'preview',
      shop.shopId,
      createdAwaiting.ticket.ticketId,
      {
        ownerLanguage: 'en',
        customerLanguage: 'en',
        spokenLanguage: 'en',
        translatedLanguage: 'en',
        originalTranscript: 'Linen shirt · Taper waist · 1.5 inch · Side seam stitch',
        translatedText: 'Linen shirt · Taper waist · 1.5 inch · Side seam stitch',
        fields: {
          garment: 'Linen shirt',
          alteration: 'Taper waist',
          measurement: '1.5',
          unit: 'inch',
          method: 'Side seam stitch',
          pickupDeadline: '',
          preservedPhrases: [],
          notes: 'Updated measurement in guest demo',
        },
      }
    );
    assert.equal(corrected.ticket.latestRevisionNumber, 2);
    assert.equal(corrected.ticket.status, 'Awaiting confirmation');

    const reconfirmed = await ticketStore.confirmTicketRevision(
      'preview',
      shop.shopId,
      createdAwaiting.ticket.ticketId,
      2
    );
    assert.equal(reconfirmed.ticket.status, 'Ready for work');
    assert.equal(reconfirmed.ticket.confirmedRevisionNumber, 2);

    const completed = await ticketStore.markTicketCompleted(
      'preview',
      shop.shopId,
      createdAwaiting.ticket.ticketId
    );
    assert.equal(completed.status, 'Completed');

    // 4. Local demo shop update stays local in preview store
    const updatedShop = await ticketStore.updateShopProfile('preview', shop.shopId, {
      shopName: 'Kaveri Bespoke Demo Studio',
      ownerName: 'Ananya Demo',
    });
    assert.equal(updatedShop.shopName, 'Kaveri Bespoke Demo Studio');

    unsubscribe();

    // 5. Simulate page refresh: guest flag remains set and created ticket reopens from localStorage
    assert.equal(isGuestSessionFlagSet(), true);
    const reloadedShop = await ticketStore.ensureShopProfile('preview', { uid: GUEST_DEMO_SHOP_ID });
    assert.equal(reloadedShop.shopName, 'Kaveri Bespoke Demo Studio');

    const reopened = await ticketStore.getTicketDetail(
      'preview',
      reloadedShop.shopId,
      'tkt-guest-manual-1'
    );
    assert.ok(reopened);
    assert.equal(reopened.ticket.garment, 'Linen shirt');
    assert.equal(reopened.ticket.status, 'Completed');
    assert.equal(reopened.revisions.length, 2);

    // 6. Exit guest mode clears ONLY the local guest flag
    clearGuestSessionFlag();
    assert.equal(isGuestSessionFlagSet(), false);
  } finally {
    env.restore();
  }
});

test('guest demo sample draft is clearly fictional and requires zero server calls', () => {
  const sample = createGuestDemoSampleDraft('2026-11-28T05:00:00.000Z');
  assert.match(sample.customerReference, /Demo/i);
  assert.match(sample.fields.notes, /Fictional guest demo/i);
  assert.equal(sample.turns.length, 1);
  assert.equal(sample.turns[0].translationPending, false);
});

test('security and isolation invariants: guest CTA placement, zero hardcoded firebase calls in workspace screens, and zero guest voice API calls', () => {
  const signInSrc = readProjectFile('components/SignInClient.tsx');
  const authSrc = readProjectFile('components/AuthProvider.tsx');
  const dashboardSrc = readProjectFile('components/DashboardClient.tsx');
  const newTicketSrc = readProjectFile('components/NewTicketClient.tsx');
  const ticketDetailSrc = readProjectFile('components/TicketDetailClient.tsx');
  const headerSrc = readProjectFile('components/WorkspaceHeader.tsx');

  // SignInClient places Continue as guest immediately after Continue with Google, with short description
  const googleIdx = signInSrc.indexOf("t('signIn.continueGoogle')");
  const guestIdx = signInSrc.indexOf("t('signIn.continueGuest')");
  const helperIdx = signInSrc.indexOf("t('signIn.guestHint')");
  assert.equal(googleIdx > -1, true, 'Continue with Google button must exist');
  assert.equal(guestIdx > googleIdx, true, 'Continue as guest must appear below Continue with Google');
  assert.equal(helperIdx > guestIdx, true, 'Guest helper line must appear below Continue as guest');
  assert.equal(MESSAGES_EN['signIn.continueGoogle'], 'Continue with Google');
  assert.equal(MESSAGES_EN['signIn.continueGuest'], 'Continue as guest');
  assert.equal(MESSAGES_EN['signIn.guestHint'], 'Explore a demo workspace without an account.');

  // Guest button must NOT be disabled by !firebaseAvailable
  const guestButtonBlock = signInSrc.slice(guestIdx - 400, guestIdx + 120);
  assert.equal(
    guestButtonBlock.includes('!firebaseAvailable'),
    false,
    'Continue as guest must remain clickable even when Firebase is unavailable'
  );

  // AuthProvider: exitGuestMode must NEVER call firebaseSignOut, and real Firebase user clears guest flag
  const exitMatch = authSrc.match(/const exitGuestMode = useCallback\([\s\S]*?\}, \[firebaseUser\]\);/);
  assert.ok(exitMatch, 'exitGuestMode must exist in AuthProvider');
  assert.equal(
    exitMatch[0].includes('firebaseSignOut'),
    false,
    'exitGuestMode must never sign out a real Firebase account'
  );
  assert.match(authSrc, /initializeShopForUser[\s\S]*clearGuestSessionFlag\(\)/);
  assert.match(authSrc, /const isGuest = !firebaseUser && firebaseStatus !== 'signed-in' && guestSession;/);
  assert.match(authSrc, /const storageMode: StorageMode = isGuest \? 'preview' : 'firebase';/);

  // Zero hardcoded 'firebase' store calls in workspace screens
  assert.equal(dashboardSrc.includes("subscribeTickets(\n      'firebase'"), false);
  assert.equal(dashboardSrc.includes("subscribeTickets('firebase'"), false);
  assert.match(dashboardSrc, /subscribeTickets\(\s*storageMode,/);

  assert.equal(newTicketSrc.includes("createTicketWithRevision('firebase'"), false);
  assert.match(newTicketSrc, /createTicketWithRevision\(storageMode, shop\.shopId/);

  assert.equal(ticketDetailSrc.includes("'firebase'"), false, 'TicketDetailClient must route all store calls via storageMode');
  assert.match(ticketDetailSrc, /getTicketDetail\(storageMode,/);
  assert.match(ticketDetailSrc, /confirmTicketRevision\(\s*storageMode,/);
  assert.match(ticketDetailSrc, /addTicketRevision\(storageMode,/);
  assert.match(ticketDetailSrc, /markTicketCompleted\(storageMode,/);

  // Guest mode guards in NewTicketClient prevent any /api/voice/transcribe or /api/voice/extract calls
  assert.match(newTicketSrc, /callExtractEndpoint[\s\S]*if \(isGuest \|\| storageMode === 'preview'\)/);
  assert.match(newTicketSrc, /transcribeRecordedBlob[\s\S]*if \(isGuest \|\| storageMode === 'preview'\)/);
  assert.match(newTicketSrc, /startRecording[\s\S]*if \(isGuest \|\| storageMode === 'preview'\)/);

  // WorkspaceHeader marks Guest demo and provides Exit guest mode calling exitGuestMode (not signOut)
  assert.match(headerSrc, /t\('header\.guestDemo'\)/);
  assert.match(headerSrc, /t\('header\.exitGuestMode'\)/);
  assert.equal(MESSAGES_EN['header.guestDemo'], 'Guest demo');
  assert.equal(MESSAGES_EN['header.exitGuestMode'], 'Exit guest mode');
  assert.match(headerSrc, /exitGuestMode\(\)/);
});

test('buildRemappedCloudBundle strips extra fields and emits strictly firestore.rules-compliant documents', () => {
  const dirtyDetail = {
    ticket: {
      ticketId: 'btc-0018',
      shopId: 'preview-shop-owner',
      ticketNumber: 'BTC-0018',
      customerName: 'Asha',
      customerReference: 'Walk-in #8',
      garment: 'Silk blouse',
      status: 'Completed' as const,
      ownerLanguage: 'en' as const,
      customerLanguage: 'ta' as const,
      latestInstructionSummary: 'Silk blouse · Shorten sleeves · 1/2 inch · Hand hem',
      latestConfirmedInstruction: 'Silk blouse · Shorten sleeves · 1/2 inch · Hand hem',
      latestFields: {
        garment: 'Silk blouse',
        alteration: 'Shorten sleeves',
        measurement: '1/2',
        unit: 'inch',
        method: 'Hand hem',
        pickupDeadline: '',
        preservedPhrases: ['half an inch'],
        notes: '',
      },
      latestRevisionNumber: 2,
      confirmedRevisionNumber: 2,
      instructionAt: '',
      pickupDeadline: '',
      createdAt: '2026-11-28T09:00:00.000Z',
      updatedAt: '2026-11-28T09:15:00.000Z',
      completedAt: '2026-11-28T09:15:00.000Z',
      reopenedAt: '2026-11-28T09:10:00.000Z',
      importedFromGuestId: 'legacy-key',
    },
    revisions: [
      {
        revisionId: 'bad id with spaces',
        revisionNumber: 2,
        ticketId: 'btc-0018',
        shopId: 'preview-shop-owner',
        spokenLanguage: 'ta' as const,
        translatedLanguage: 'en' as const,
        originalTranscript: 'அரை இன்ச் குறைக்கவும்',
        translatedText: 'Shorten by half an inch',
        instructionSummary: 'Silk blouse · Shorten sleeves · 1/2 inch · Hand hem',
        fields: {
          garment: 'Silk blouse',
          alteration: 'Shorten sleeves',
          measurement: '1/2',
          unit: 'inch',
          method: 'Hand hem',
          pickupDeadline: '',
          preservedPhrases: [],
          notes: '',
        },
        changes: [],
        missingFields: [],
        instructionAt: '',
        status: 'Confirmed' as const,
        confirmedAt: '',
        createdAt: '2026-11-28T09:10:00.000Z',
      },
    ],
    turns: [
      {
        turnId: 'dup-turn',
        ticketId: 'btc-0018',
        shopId: 'preview-shop-owner',
        speaker: 'customer' as const,
        sourceLanguage: 'ta' as const,
        targetLanguage: 'en' as const,
        originalText: 'அரை இன்ச் குறைக்கவும்',
        translatedText: 'Shorten by half an inch',
        revisionNumber: 0,
        createdAt: '',
      },
      {
        turnId: 'dup-turn',
        ticketId: 'btc-0018',
        shopId: 'preview-shop-owner',
        speaker: 'owner' as const,
        sourceLanguage: 'en' as const,
        targetLanguage: 'ta' as const,
        originalText: 'Okay',
        translatedText: 'சரி',
        revisionNumber: 2,
        createdAt: '2026-11-28T09:11:00.000Z',
      },
    ],
  };

  const bundle = ticketStore.buildRemappedCloudBundle(
    dirtyDetail,
    'OwnerUid12345',
    'imp-1234567890abcdef',
    'BTC-0003'
  );

  // Strict allowed keys check matching firestore.rules isValidTicket
  const allowedTicketKeys = new Set([
    'ticketId',
    'shopId',
    'ticketNumber',
    'customerName',
    'customerReference',
    'garment',
    'status',
    'ownerLanguage',
    'customerLanguage',
    'latestInstructionSummary',
    'latestConfirmedInstruction',
    'latestFields',
    'latestRevisionNumber',
    'confirmedRevisionNumber',
    'instructionAt',
    'pickupDeadline',
    'createdAt',
    'updatedAt',
  ]);
  for (const key of Object.keys(bundle.ticket)) {
    assert.equal(allowedTicketKeys.has(key), true, `Unexpected ticket key: ${key}`);
  }
  assert.equal(bundle.ticket.ticketId, 'imp-1234567890abcdef');
  assert.equal(bundle.ticket.ticketNumber, 'BTC-0003');
  assert.equal(bundle.ticket.shopId, 'OwnerUid12345');
  assert.equal(bundle.ticket.status, 'Completed');
  assert.equal(bundle.ticket.latestRevisionNumber, 2);
  assert.equal(bundle.ticket.confirmedRevisionNumber, 2);
  assert.equal(bundle.ticket.instructionAt.length >= 1 && bundle.ticket.instructionAt.length <= 64, true);

  // Revision ID normalized & empty confirmedAt omitted
  assert.equal(bundle.revisions[0]?.revisionId, 'rev-0002');
  assert.equal('confirmedAt' in (bundle.revisions[0] ?? {}), false);
  assert.equal((bundle.revisions[0]?.instructionAt.length ?? 0) >= 1, true);

  // Turn IDs deduplicated & revisionNumber >= 1
  assert.notEqual(bundle.turns[0]?.turnId, bundle.turns[1]?.turnId);
  assert.equal(bundle.turns[0]?.revisionNumber, 1);
  assert.equal(bundle.turns[1]?.revisionNumber, 2);
});

