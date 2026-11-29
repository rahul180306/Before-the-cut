import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { buildMinimalOfflineSnapshot } from './lib/offline-queue-db.ts';
import { shouldRegisterServiceWorker } from './lib/sw-registration.ts';
import type { TicketRecord } from './lib/types.ts';

function makeFullTicket(overrides: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticketId: 'tkt-off-1',
    shopId: 'owner-uid-1',
    ticketNumber: 'BTC-0042',
    customerName: 'Ananya Krishnan',
    customerReference: 'Mobile 9840012345',
    garment: 'Kanchipuram silk blouse',
    status: 'Ready for work',
    ownerLanguage: 'ta',
    customerLanguage: 'ta',
    latestInstructionSummary: 'Shorten sleeves by 1 inch, keep gold border',
    latestConfirmedInstruction: 'Shorten sleeves by 1 inch, keep gold border',
    latestFields: {
      garment: 'Kanchipuram silk blouse',
      alteration: 'Shorten sleeves',
      measurement: '1',
      unit: 'inch',
      method: 'Fold only',
      pickupDeadline: '2026-11-28T11:30:00.000Z',
      preservedPhrases: ['keep gold border'],
      notes: 'Sensitive customer sizing note',
    },
    latestRevisionNumber: 2,
    confirmedRevisionNumber: 2,
    instructionAt: '2026-11-27T08:00:00.000Z',
    pickupDeadline: '2026-11-28T11:30:00.000Z',
    createdAt: '2026-11-27T08:00:00.000Z',
    updatedAt: '2026-11-27T09:15:00.000Z',
    ...overrides,
  };
}

test('buildMinimalOfflineSnapshot strictly minimizes stored fields and isolates by owner UID', () => {
  const ownTicket = makeFullTicket({ shopId: 'owner-uid-1', ticketId: 'tkt-own' });
  const otherShopTicket = makeFullTicket({
    shopId: 'owner-uid-2',
    ticketId: 'tkt-foreign',
    ticketNumber: 'BTC-9999',
  });

  const snapshot = buildMinimalOfflineSnapshot({
    uid: 'owner-uid-1',
    sessionEpoch: 'epoch-abc',
    shop: {
      shopName: 'Kaveri Boutique',
      shopCode: 'SHOP-101',
      timezone: 'Asia/Kolkata',
    },
    tickets: [ownTicket, otherShopTicket],
    syncedAt: '2026-11-27T09:30:00.000Z',
  });

  assert.equal(snapshot.uid, 'owner-uid-1');
  assert.equal(snapshot.sessionEpoch, 'epoch-abc');
  assert.equal(snapshot.tickets.length, 1);
  assert.equal(snapshot.tickets[0]?.ticketId, 'tkt-own');

  // Verify exact allowed keys only — zero customer PII, notes, measurements, or transcripts
  const storedKeys = Object.keys(snapshot.tickets[0]!).sort();
  assert.deepEqual(storedKeys, [
    'garment',
    'pickupDeadline',
    'status',
    'ticketId',
    'ticketNumber',
    'updatedAt',
  ]);

  const json = JSON.stringify(snapshot);
  assert.doesNotMatch(json, /Ananya Krishnan/);
  assert.doesNotMatch(json, /9840012345/);
  assert.doesNotMatch(json, /Sensitive customer sizing note/);
  assert.doesNotMatch(json, /BTC-9999/);
});

test('shouldRegisterServiceWorker strictly gates production secure hosts and blocks dev & ais-dev-*', () => {
  // Blocked in development
  assert.equal(
    shouldRegisterServiceWorker({
      nodeEnv: 'development',
      protocol: 'https:',
      hostname: 'beforethecut.app',
      hasServiceWorker: true,
    }),
    false
  );

  // Blocked on AI Studio dev preview host even if nodeEnv were production
  assert.equal(
    shouldRegisterServiceWorker({
      nodeEnv: 'production',
      protocol: 'https:',
      hostname: 'ais-dev-abc123.us-west1.run.app',
      hasServiceWorker: true,
    }),
    false
  );

  // Blocked on insecure HTTP non-localhost
  assert.equal(
    shouldRegisterServiceWorker({
      nodeEnv: 'production',
      protocol: 'http:',
      hostname: 'shop.example.com',
      hasServiceWorker: true,
    }),
    false
  );

  // Blocked if browser lacks serviceWorker
  assert.equal(
    shouldRegisterServiceWorker({
      nodeEnv: 'production',
      protocol: 'https:',
      hostname: 'beforethecut.app',
      hasServiceWorker: false,
    }),
    false
  );

  // Allowed in production on HTTPS non-dev host (including ais-pre-* / deployed hosts)
  assert.equal(
    shouldRegisterServiceWorker({
      nodeEnv: 'production',
      protocol: 'https:',
      hostname: 'beforethecut.app',
      hasServiceWorker: true,
    }),
    true
  );

  // Allowed in production on localhost
  assert.equal(
    shouldRegisterServiceWorker({
      nodeEnv: 'production',
      protocol: 'http:',
      hostname: 'localhost',
      hasServiceWorker: true,
    }),
    true
  );
});

test('Direct Workbox service worker source uses workbox-* modules directly and never caches API/RSC routes', () => {
  const swSource = readFileSync(new URL('./sw-src/sw.ts', import.meta.url), 'utf8');
  assert.match(swSource, /from 'workbox-core'/);
  assert.match(swSource, /from 'workbox-precaching'/);
  assert.match(swSource, /from 'workbox-routing'/);
  assert.match(swSource, /NavigationRoute/);
  assert.match(swSource, /\/offline-dashboard/);
  assert.match(swSource, /rsc/i);
  assert.doesNotMatch(swSource, /serwist/i);

  const buildScript = readFileSync(
    new URL('./scripts/build-workbox-sw.mjs', import.meta.url),
    'utf8'
  );
  assert.match(buildScript, /workbox-build/);
  assert.match(buildScript, /injectManifest/);
  assert.doesNotMatch(buildScript, /serwist/i);
});
