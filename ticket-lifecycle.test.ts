import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReopenedTicket, canReopenTicket } from './lib/types.ts';
import type { TicketRecord } from './lib/types.ts';

// Clearly labelled test fixture for Before the Cut ticket-lifecycle verification
const FIXTURE_READY_DUE_TODAY: TicketRecord = {
  ticketId: 'tkt-fixture-0002',
  shopId: 'fixture-shop-uid',
  ticketNumber: 'BTC-0002',
  customerName: '',
  customerReference: 'Counter #22',
  garment: 'Cotton kurta',
  status: 'Ready for work',
  ownerLanguage: 'en',
  customerLanguage: 'en',
  latestInstructionSummary: 'Cotton kurta · Take in side seams · 1 inch · Double stitch',
  latestConfirmedInstruction: 'Cotton kurta · Take in side seams · 1 inch · Double stitch',
  latestFields: {
    garment: 'Cotton kurta',
    alteration: 'Take in side seams',
    measurement: '1',
    unit: 'inch',
    method: 'Double stitch',
    pickupDeadline: '2026-11-27T13:30:00.000Z',
    preservedPhrases: [],
    notes: '',
  },
  latestRevisionNumber: 1,
  confirmedRevisionNumber: 1,
  instructionAt: '2026-11-26T10:00:00.000Z',
  pickupDeadline: '2026-11-27T13:30:00.000Z',
  createdAt: '2026-11-26T10:00:00.000Z',
  updatedAt: '2026-11-26T10:05:00.000Z',
};

test('a completed ticket goes back to Ready for work with revisions unchanged', () => {
  const done = { ...FIXTURE_READY_DUE_TODAY, status: 'Completed' as const };
  const reopened = buildReopenedTicket(done, '2026-11-28T10:00:00.000Z');
  assert.equal(reopened.status, 'Ready for work');
  assert.equal(reopened.confirmedRevisionNumber, done.confirmedRevisionNumber);
  assert.equal(reopened.latestRevisionNumber, done.latestRevisionNumber);
});

test('only completed tickets can be reopened', () => {
  assert.equal(canReopenTicket({ status: 'Ready for work' }), false);
  assert.throws(() =>
    buildReopenedTicket(FIXTURE_READY_DUE_TODAY, '2026-11-28T10:00:00.000Z')
  );
});
