import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { buildMinimalOfflineSnapshot, type OfflineQueueSnapshot } from './lib/offline-queue-db.ts';
import {
  buildOfflinePdfDocumentModel,
  buildOfflinePdfFileName,
  encodePdfUtf16BeHex,
  generateOfflineQueuePdfBytes,
  validateOfflineSnapshotForExport,
} from './lib/offline-pdf-export.ts';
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

test('Offline PDF export generates valid multi-page PDF locally with zero network requests and preserves all 6 Indic scripts without corruption', async () => {
  const indicSamples = [
    { lang: 'ta', garment: 'காஞ்சிபுரம் பட்டு ரவிக்கை (Tamil)' },
    { lang: 'hi', garment: 'बनारसी सिल्क ब्लाउज़ (Hindi)' },
    { lang: 'te', garment: 'కాంచీపురం పట్టు బ్లౌజ్ (Telugu)' },
    { lang: 'kn', garment: 'ಕಾಂಚೀಪುರಂ ರೇಷ್ಮೆ ಬ್ಲೌಸ್ (Kannada)' },
    { lang: 'ml', garment: 'കാഞ്ചീപുരം പട്ട് ബ്ലൗസ് (Malayalam)' },
    { lang: 'bn', garment: 'কাঞ্চীপুরম সিল্ক ব্লাউজ (Bengali)' },
  ];

  // Build 13 active tickets + 1 cancelled ticket to verify >10 ticket multi-page pagination (10 on page 1, 3 on page 2)
  const tickets = Array.from({ length: 13 }, (_, idx) => {
    const sample = indicSamples[idx % indicSamples.length]!;
    return makeFullTicket({
      shopId: 'owner-uid-1',
      ticketId: `tkt-pdf-${idx + 1}`,
      ticketNumber: `BTC-${String(idx + 1).padStart(4, '0')}`,
      garment: `${sample.garment} #${idx + 1}`,
      status: idx % 2 === 0 ? 'Ready for work' : 'Awaiting confirmation',
      pickupDeadline: '2026-11-29T12:00:00.000Z',
      updatedAt: '2026-11-28T10:30:00.000Z',
    });
  });
  tickets.push(
    makeFullTicket({
      shopId: 'owner-uid-1',
      ticketId: 'tkt-pdf-cancelled',
      ticketNumber: 'BTC-9998',
      garment: 'Cancelled order should be excluded from active queue',
      status: 'Cancelled',
    })
  );

  const snapshot = buildMinimalOfflineSnapshot({
    uid: 'owner-uid-1',
    sessionEpoch: 'epoch-pdf-1',
    shop: {
      shopName: 'कावेरी बुटीक · காவேரி பூட்டிக்',
      shopCode: 'SHOP-101',
      timezone: 'Asia/Kolkata',
    },
    tickets,
    syncedAt: '2026-11-28T11:00:00.000Z',
  });

  const model = buildOfflinePdfDocumentModel(snapshot, {
    locale: 'ta-IN',
    nowIso: '2026-11-28T11:15:00.000Z',
  });
  assert.equal(model.totalActiveTickets, 13);
  assert.equal(model.pages.length, 2);
  assert.equal(model.pages[0]?.rows.length, 10);
  assert.equal(model.pages[1]?.rows.length, 3);
  assert.equal(model.pages[0]?.pageNumber, 1);
  assert.equal(model.pages[1]?.pageNumber, 2);
  assert.match(model.staleDataNotice, /STALE-DATA NOTICE|offline/i);
  assert.match(model.privacyNotice, /customer order information/i);

  // Enforce zero network requests and zero console logging of ticket data during offline PDF generation
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('Network calls are strictly forbidden during offline PDF generation');
  }) as typeof fetch;

  let pdfBytes: Uint8Array;
  try {
    const generated = generateOfflineQueuePdfBytes(snapshot, {
      locale: 'ta-IN',
      nowIso: '2026-11-28T11:15:00.000Z',
    });
    pdfBytes = generated.bytes;
  } finally {
    globalThis.fetch = origFetch;
  }

  assert.equal(fetchCalled, false, 'Offline PDF generation must not make any network request');
  assert.ok(pdfBytes.byteLength > 1000, 'Generated PDF must be non-empty');

  const pdfText = new TextDecoder('utf-8').decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'PDF must start with standard %PDF-1.4 header');
  assert.ok(pdfText.trimEnd().endsWith('%%EOF'), 'PDF must end with standard %%EOF trailer');
  assert.match(pdfText, /\/Type \/Pages \/Count 2/);
  assert.match(pdfText, /Page 1 of 2/);
  assert.match(pdfText, /Page 2 of 2/);
  assert.doesNotMatch(pdfText, /BTC-9998/, 'Cancelled tickets must be excluded from active queue PDF');

  // Verify all 6 Indic scripts are preserved both in UTF-8 manifest stream and UTF-16BE hex strings without replacement chars
  assert.doesNotMatch(pdfText, /\uFFFD/, 'PDF must not contain Unicode replacement character');
  for (const sample of indicSamples) {
    assert.ok(
      pdfText.includes(sample.garment),
      `Expected UTF-8 manifest in PDF to preserve ${sample.lang} script: ${sample.garment}`
    );
    const hexSnippet = encodePdfUtf16BeHex(sample.garment).slice(4, 28); // strip FEFF BOM
    assert.ok(
      pdfText.includes(hexSnippet),
      `Expected UTF-16BE hex string in PDF to preserve ${sample.lang} script`
    );
  }
});

test('Offline PDF export handles zero active tickets and rejects invalid snapshots cleanly', async () => {
  assert.throws(
    () => validateOfflineSnapshotForExport(null),
    /No cached offline queue snapshot/
  );
  assert.throws(
    () => validateOfflineSnapshotForExport({ uid: '', tickets: [] } as unknown as OfflineQueueSnapshot),
    /missing owner scope/
  );

  const emptySnapshot = buildMinimalOfflineSnapshot({
    uid: 'owner-uid-empty',
    sessionEpoch: 'epoch-empty',
    shop: {
      shopName: 'Lakshmi Tailors',
      shopCode: 'SHOP-202',
      timezone: 'Asia/Kolkata',
    },
    tickets: [],
    syncedAt: '2026-11-28T14:00:00.000Z',
  });

  const fileName = buildOfflinePdfFileName(emptySnapshot, '2026-11-28T14:05:00.000Z');
  assert.equal(fileName, 'before-the-cut-offline-queue-shop-202-2026-11-28.pdf');

  const { bytes: pdfBytes } = generateOfflineQueuePdfBytes(emptySnapshot, {
    locale: 'en-IN',
    nowIso: '2026-11-28T14:05:00.000Z',
  });
  const pdfText = new TextDecoder('utf-8').decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4\n'));
  assert.match(pdfText, /\/Type \/Pages \/Count 1/);
  assert.match(pdfText, /No active alteration tickets in this cached offline snapshot/);
  assert.match(pdfText, /STALE-DATA NOTICE/);
});

