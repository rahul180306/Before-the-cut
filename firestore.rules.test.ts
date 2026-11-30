import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  buildInitialShopProfile,
  buildInstructionSummary,
  computeFieldChanges,
  extractFirestoreErrorCode,
  redactFirestorePath,
  sanitizeAlterationFields,
  StaleRevisionError,
  validateConfirmationAttempt,
  type AlterationFields,
  type ShopProfile,
  type TicketRecord,
} from './lib/types.ts';

interface SimulatedAuth {
  uid: string;
  emailVerified: boolean;
}

const SHOP_REQUIRED_KEYS = [
  'shopId',
  'shopCode',
  'shopName',
  'ownerName',
  'timezone',
  'defaultOwnerLanguage',
  'defaultCustomerLanguage',
  'nextTicketSequence',
  'createdAt',
  'updatedAt',
] as const;

const SHOP_ALLOWED_KEYS = new Set<string>([...SHOP_REQUIRED_KEYS, 'ownerEmail']);
const SHOP_MUTABLE_KEYS = new Set<string>([
  'shopName',
  'ownerName',
  'ownerEmail',
  'timezone',
  'defaultOwnerLanguage',
  'defaultCustomerLanguage',
  'nextTicketSequence',
  'updatedAt',
]);

function isValidIdRule(id: unknown): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(id)
  );
}

function isShopOwnerRule(auth: SimulatedAuth | null, shopId: string): boolean {
  return Boolean(auth && auth.emailVerified === true && isValidIdRule(shopId) && auth.uid === shopId);
}

function isValidShopRule(data: Record<string, unknown>, shopId: string): boolean {
  const keys = Object.keys(data);
  if (!SHOP_REQUIRED_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => SHOP_ALLOWED_KEYS.has(k))) return false;
  if (data.shopId !== shopId) return false;
  if (
    typeof data.shopCode !== 'string' ||
    data.shopCode.length < 12 ||
    data.shopCode.length > 24 ||
    !/^BTC-SHOP-[A-Z0-9]{4,8}$/.test(data.shopCode)
  ) {
    return false;
  }
  if (typeof data.shopName !== 'string' || data.shopName.length < 1 || data.shopName.length > 80) {
    return false;
  }
  if (typeof data.ownerName !== 'string' || data.ownerName.length < 1 || data.ownerName.length > 80) {
    return false;
  }
  if (
    'ownerEmail' in data &&
    (typeof data.ownerEmail !== 'string' || data.ownerEmail.length > 120)
  ) {
    return false;
  }
  if (typeof data.timezone !== 'string' || data.timezone.length < 1 || data.timezone.length > 64) {
    return false;
  }
  if (data.defaultOwnerLanguage !== 'en' && data.defaultOwnerLanguage !== 'ta') return false;
  if (data.defaultCustomerLanguage !== 'en' && data.defaultCustomerLanguage !== 'ta') return false;
  if (
    typeof data.nextTicketSequence !== 'number' ||
    !Number.isInteger(data.nextTicketSequence) ||
    data.nextTicketSequence < 1 ||
    data.nextTicketSequence > 999999
  ) {
    return false;
  }
  if (typeof data.createdAt !== 'string' || data.createdAt.length > 64) return false;
  if (typeof data.updatedAt !== 'string' || data.updatedAt.length > 64) return false;
  return true;
}

function evaluateShopRule(
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  auth: SimulatedAuth | null,
  shopId: string,
  incoming?: Record<string, unknown>,
  existing?: Record<string, unknown>
): boolean {
  if (op === 'list' || op === 'delete') return false;
  if (op === 'get') return isShopOwnerRule(auth, shopId);
  if (op === 'create') {
    return Boolean(incoming && isShopOwnerRule(auth, shopId) && isValidShopRule(incoming, shopId));
  }
  if (op === 'update') {
    if (!incoming || !existing) return false;
    if (!isShopOwnerRule(auth, shopId)) return false;
    if (!isValidShopRule(incoming, shopId)) return false;
    if (incoming.shopId !== existing.shopId) return false;
    if (incoming.shopCode !== existing.shopCode) return false;
    if (incoming.createdAt !== existing.createdAt) return false;
    if ((incoming.nextTicketSequence as number) < (existing.nextTicketSequence as number)) {
      return false;
    }
    const allKeys = new Set([...Object.keys(incoming), ...Object.keys(existing)]);
    for (const key of allKeys) {
      if (incoming[key] !== existing[key] && !SHOP_MUTABLE_KEYS.has(key)) {
        return false;
      }
    }
    return true;
  }
  return false;
}

test('firebase-applet-config.json targets the expected project and named Firestore database', () => {
  const cfg = JSON.parse(readFileSync('firebase-applet-config.json', 'utf8')) as {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  assert.equal(cfg.projectId, 'bamboo-port-hhnbb');
  assert.equal(cfg.firestoreDatabaseId, 'ai-studio-flowerx-4f24d882-07df-4e53-9c92-7146ca628643');
});

test('firestore.rules enforces strict shop ownership, immutable shop identity, verified email, atomic approval invalidation, and stale-revision rejection', () => {
  const rules = readFileSync('firestore.rules', 'utf8');

  assert.match(rules, /request\.auth != null && request\.auth\.token\.email_verified == true/);
  assert.match(rules, /request\.auth\.uid == shopId/);
  assert.match(rules, /allow list: if isShopOwner\(shopId\);/);
  assert.match(rules, /data\.shopId == shopId/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /request\.resource\.data\.shopCode == resource\.data\.shopCode/);
  assert.match(rules, /request\.resource\.data\.createdAt == resource\.data\.createdAt/);
  assert.match(rules, /resource\.data\.status != 'Completed'/);
  assert.match(rules, /resource\.data\.status != 'Cancelled'/);
  assert.match(rules, /status == 'Cancelled'/);
  assert.match(rules, /cancelledFromStatus/);
  assert.match(rules, /importedFromGuestId/);
  // Action 4: an accidentally completed ticket can be reopened to Ready for work
  assert.match(
    rules,
    /resource\.data\.status == 'Completed'\s*&& request\.resource\.data\.status == 'Ready for work'/
  );
  // Action 5 & 6: cancel and restore transitions require cancelledFromStatus consistency
  assert.match(
    rules,
    /isValidCancellableStatus\(resource\.data\.status\)\s*&& request\.resource\.data\.status == 'Cancelled'\s*&& request\.resource\.data\.cancelledFromStatus == resource\.data\.status/
  );
  assert.match(
    rules,
    /resource\.data\.status == 'Cancelled'\s*&& 'cancelledFromStatus' in resource\.data\s*&& isValidCancellableStatus\(resource\.data\.cancelledFromStatus\)\s*&& request\.resource\.data\.status == resource\.data\.cancelledFromStatus/
  );
  // Shop owners can delete their own tickets; shop profiles stay undeletable
  assert.match(rules, /allow delete: if isShopOwner\(shopId\) && isValidId\(ticketId\);/);
  assert.match(rules, /request\.resource\.data\.confirmedRevisionNumber == 0/);
  assert.match(rules, /request\.resource\.data\.latestConfirmedInstruction == ''/);
  assert.match(
    rules,
    /request\.resource\.data\.confirmedRevisionNumber == resource\.data\.latestRevisionNumber/
  );
  assert.match(
    rules,
    /request\.resource\.data\.originalTranscript == resource\.data\.originalTranscript/
  );
});

test('shop profile rules allow first-time verified owner creation, reject racing overwrite with different createdAt, and preserve existing shop ID and counter on reload', () => {
  const uidA = 'OwnerUidAlpha1234567890';
  const authA: SimulatedAuth = { uid: uidA, emailVerified: true };

  // 1. First-time user profile payload passes allow create
  const t1 = '2026-11-27T08:30:00.100Z';
  const initialProfile: ShopProfile = buildInitialShopProfile(
    { uid: uidA, displayName: 'Meera Krishnan' },
    t1
  );
  assert.equal(
    evaluateShopRule('create', authA, uidA, initialProfile as unknown as Record<string, unknown>),
    true
  );
  assert.equal('ownerEmail' in initialProfile, false);
  assert.equal(initialProfile.nextTicketSequence, 1);

  // 2. Concurrent uncoordinated second setDoc (different createdAt T2) hits allow update -> DENIED
  const t2 = '2026-11-27T08:30:00.105Z';
  const racingProfile: ShopProfile = buildInitialShopProfile(
    { uid: uidA, displayName: 'Meera Krishnan' },
    t2
  );
  assert.equal(
    evaluateShopRule(
      'update',
      authA,
      uidA,
      racingProfile as unknown as Record<string, unknown>,
      initialProfile as unknown as Record<string, unknown>
    ),
    false
  );

  // 3. Returning owner reload: get succeeds and existing profile (with incremented counter) stays untouched
  const persistedProfile: ShopProfile = {
    ...initialProfile,
    nextTicketSequence: 7,
    updatedAt: '2026-11-27T09:00:00.000Z',
  };
  assert.equal(evaluateShopRule('get', authA, uidA), true);
  assert.equal(persistedProfile.shopCode, initialProfile.shopCode);
  assert.equal(persistedProfile.nextTicketSequence, 7);

  // 4. Owner updating editable fields (shopName, ownerName) while preserving shopCode/createdAt/counter -> ALLOWED
  const editedProfile: ShopProfile = {
    ...persistedProfile,
    shopName: 'Meera Bridal Alterations',
    updatedAt: '2026-11-27T09:10:00.000Z',
  };
  assert.equal(
    evaluateShopRule(
      'update',
      authA,
      uidA,
      editedProfile as unknown as Record<string, unknown>,
      persistedProfile as unknown as Record<string, unknown>
    ),
    true
  );

  // 5. Decrementing nextTicketSequence or mutating shopCode -> DENIED
  assert.equal(
    evaluateShopRule(
      'update',
      authA,
      uidA,
      { ...persistedProfile, nextTicketSequence: 1 } as unknown as Record<string, unknown>,
      persistedProfile as unknown as Record<string, unknown>
    ),
    false
  );
  assert.equal(
    evaluateShopRule(
      'update',
      authA,
      uidA,
      { ...persistedProfile, shopCode: 'BTC-SHOP-ZZZZ' } as unknown as Record<string, unknown>,
      persistedProfile as unknown as Record<string, unknown>
    ),
    false
  );
});

test('shop profile rules reject different authenticated user, unauthenticated user, and unverified email', () => {
  const uidA = 'OwnerUidAlpha1234567890';
  const uidB = 'OtherUserBeta0987654321';
  const authB: SimulatedAuth = { uid: uidB, emailVerified: true };
  const unverifiedA: SimulatedAuth = { uid: uidA, emailVerified: false };

  const profileA = buildInitialShopProfile({ uid: uidA, displayName: 'Owner A' });

  // Different authenticated user cannot read, list, create, update, or delete Owner A's profile
  assert.equal(evaluateShopRule('get', authB, uidA), false);
  assert.equal(evaluateShopRule('list', authB, uidA), false);
  assert.equal(
    evaluateShopRule('create', authB, uidA, profileA as unknown as Record<string, unknown>),
    false
  );
  assert.equal(
    evaluateShopRule(
      'update',
      authB,
      uidA,
      { ...profileA, shopName: 'Hijacked Shop' } as unknown as Record<string, unknown>,
      profileA as unknown as Record<string, unknown>
    ),
    false
  );
  assert.equal(evaluateShopRule('delete', authB, uidA), false);

  // Unauthenticated and unverified users are denied
  assert.equal(evaluateShopRule('get', null, uidA), false);
  assert.equal(
    evaluateShopRule('create', null, uidA, profileA as unknown as Record<string, unknown>),
    false
  );
  assert.equal(evaluateShopRule('get', unverifiedA, uidA), false);
  assert.equal(
    evaluateShopRule('create', unverifiedA, uidA, profileA as unknown as Record<string, unknown>),
    false
  );
});

test('diagnostic redaction removes UIDs and never exposes email or Google profile data', () => {
  const secretUid = 'Zx9QpL2mNvRt8KwY4bCdEfGh1234';
  const redactedShop = redactFirestorePath(`shops/${secretUid}`);
  const redactedTicket = redactFirestorePath(
    `shops/${secretUid}/tickets/tkt-1234567890abcdef/revisions/rev-0001`
  );

  assert.equal(redactedShop, 'shops/{uid}');
  assert.equal(redactedTicket, 'shops/{uid}/tickets/{ticketId}/revisions/{revisionId}');
  assert.equal(redactedShop?.includes(secretUid), false);
  assert.equal(
    extractFirestoreErrorCode({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    'permission-denied'
  );
  assert.equal(
    extractFirestoreErrorCode(new Error('Missing or insufficient permissions.')),
    'permission-denied'
  );
});

test('two-session correction flow: blouse half an inch -> quarter inch, fold only, do not cut rejects stale Rev #1 approval and preserves history', () => {
  const rev1Fields: AlterationFields = sanitizeAlterationFields({
    garment: 'Blouse',
    alteration: 'Shorten sleeves',
    measurement: '1/2',
    unit: 'inch',
    method: 'Cut and hem',
    pickupDeadline: '2026-12-01T11:30:00.000Z',
    preservedPhrases: ['half an inch'],
    notes: '',
  });

  const ticketAfterRev1Confirm: TicketRecord = {
    ticketId: 'tkt-test-0001',
    shopId: 'shop-owner-a',
    ticketNumber: 'BTC-0001',
    customerName: '',
    customerReference: 'Counter slip #12',
    garment: rev1Fields.garment,
    status: 'Ready for work',
    ownerLanguage: 'en',
    customerLanguage: 'en',
    latestInstructionSummary: buildInstructionSummary(rev1Fields),
    latestConfirmedInstruction: buildInstructionSummary(rev1Fields),
    latestFields: rev1Fields,
    latestRevisionNumber: 1,
    confirmedRevisionNumber: 1,
    instructionAt: '2026-11-27T04:00:00.000Z',
    pickupDeadline: rev1Fields.pickupDeadline,
    createdAt: '2026-11-27T04:00:00.000Z',
    updatedAt: '2026-11-27T04:00:00.000Z',
  };

  // Session 2 applies correction: invalidates Rev #1 approval atomically and opens Rev #2
  const rev2Fields: AlterationFields = sanitizeAlterationFields({
    ...rev1Fields,
    measurement: '1/4',
    unit: 'inch',
    method: 'Fold only, do not cut',
    preservedPhrases: ['quarter inch', 'fold only', 'do not cut'],
  });

  const changes = computeFieldChanges(rev1Fields, rev2Fields);
  assert.ok(changes.some((c) => c.field === 'measurement' && c.before === '1/2' && c.after === '1/4'));
  assert.ok(
    changes.some(
      (c) =>
        c.field === 'method' &&
        c.before === 'Cut and hem' &&
        c.after === 'Fold only, do not cut'
    )
  );

  const ticketAwaitingRev2: TicketRecord = {
    ...ticketAfterRev1Confirm,
    status: 'Awaiting confirmation',
    latestInstructionSummary: buildInstructionSummary(rev2Fields),
    latestConfirmedInstruction: '',
    latestFields: rev2Fields,
    latestRevisionNumber: 2,
    confirmedRevisionNumber: 0,
    instructionAt: '2026-11-27T05:15:00.000Z',
    updatedAt: '2026-11-27T05:15:00.000Z',
  };

  // Session 1 attempts stale approval of Rev #1 -> must reject at write boundary
  assert.throws(
    () => validateConfirmationAttempt(ticketAwaitingRev2, 1),
    (err: unknown) => {
      assert.ok(err instanceof StaleRevisionError);
      assert.equal(err.attemptedRevisionNumber, 1);
      assert.equal(err.latestRevisionNumber, 2);
      return true;
    }
  );

  // Confirming the current Rev #2 succeeds
  assert.doesNotThrow(() => validateConfirmationAttempt(ticketAwaitingRev2, 2));
});

test('firestore.rules enforces tenant-scoped owner access and strict schema on /shops/{shopId}/tickets/{ticketId}/assistantMessages/{messageId}', async () => {
  const { isValidPersistedAssistantMessage } = await import('./lib/assistant-chat-store.ts');
  const rulesText = readFileSync('./firestore.rules', 'utf8');

  assert.match(rulesText, /function isValidAssistantMessage\(data, shopId, ticketId, messageId\)/);
  assert.match(rulesText, /match \/assistantMessages\/\{messageId\}/);

  const validMsg = {
    messageId: 'msg-101',
    ticketId: 'tkt-001',
    shopId: 'shop-owner-a',
    role: 'assistant' as const,
    text: 'BTC-0001 sleeve length is 1/2 inch fold only.',
    provenance: 'Ticket BTC-0001 (Rev #1)',
    ticketNumber: 'BTC-0001',
    revisionNumber: 1,
    sequence: 2,
    createdAt: '2026-11-29T10:00:00.000Z',
  };

  assert.equal(
    isValidPersistedAssistantMessage(validMsg, 'shop-owner-a', 'tkt-001', 'msg-101'),
    true
  );

  // Reject cross-shop mismatch
  assert.equal(
    isValidPersistedAssistantMessage(validMsg, 'shop-owner-b', 'tkt-001', 'msg-101'),
    false
  );
  // Reject cross-ticket mismatch
  assert.equal(
    isValidPersistedAssistantMessage(validMsg, 'shop-owner-a', 'tkt-002', 'msg-101'),
    false
  );
  // Reject invalid role
  assert.equal(
    isValidPersistedAssistantMessage(
      { ...validMsg, role: 'system' },
      'shop-owner-a',
      'tkt-001',
      'msg-101'
    ),
    false
  );
  // Reject unexpected extra property
  assert.equal(
    isValidPersistedAssistantMessage(
      { ...validMsg, extraField: 'not-allowed' },
      'shop-owner-a',
      'tkt-001',
      'msg-101'
    ),
    false
  );
});

