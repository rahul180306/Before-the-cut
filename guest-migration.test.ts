import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GUEST_SAMPLE_TICKET_ID, remapGuestTicket } from './lib/types.ts';
import type { TicketDetail, TicketRecord } from './lib/types.ts';

// Clearly labelled test fixture for Before the Cut guest-migration verification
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

const guest: TicketDetail = {
  ticket: {
    ...FIXTURE_READY_DUE_TODAY,
    ticketId: 'btc-0018',
    ticketNumber: 'BTC-0018',
    shopId: 'preview-shop-owner',
    latestRevisionNumber: 2,
    confirmedRevisionNumber: 2,
  },
  revisions: [
    {
      revisionId: 'rev-0002',
      revisionNumber: 2,
      ticketId: 'btc-0018',
      shopId: 'preview-shop-owner',
    } as TicketDetail['revisions'][number],
  ],
  turns: [
    {
      turnId: 'turn-0001',
      ticketId: 'btc-0018',
      shopId: 'preview-shop-owner',
    } as TicketDetail['turns'][number],
  ],
};

test('ticket, revisions and turns get the real shop and new number', () => {
  const out = remapGuestTicket(guest, 'btc-0005', 'BTC-0005', 'real-shop');
  assert.equal(out.ticket.ticketId, 'btc-0005');
  assert.equal(out.ticket.ticketNumber, 'BTC-0005');
  assert.equal(out.ticket.shopId, 'real-shop');
  assert.equal(out.revisions[0]?.ticketId, 'btc-0005');
  assert.equal(out.revisions[0]?.shopId, 'real-shop');
  assert.equal(out.revisions[0]?.revisionNumber, 2);
  assert.equal(out.turns[0]?.ticketId, 'btc-0005');
  assert.equal(out.turns[0]?.shopId, 'real-shop');
});

test('status and confirmed revision are kept', () => {
  const out = remapGuestTicket(guest, 'btc-0005', 'BTC-0005', 'real-shop');
  assert.equal(out.ticket.status, guest.ticket.status);
  assert.equal(out.ticket.confirmedRevisionNumber, 2);
});

test('the built-in sample ticket is the one excluded from migration', () => {
  assert.equal(GUEST_SAMPLE_TICKET_ID, 'btc-0017');
});

test('guest Ask Luna chat storage key matches removeGuestTicket cleanup key', async () => {
  const { resolveAuthorizedChatScope } = await import('./lib/assistant-chat-store.ts');
  const { GUEST_DEMO_SHOP_ID } = await import('./lib/guest-session.ts');
  const scope = resolveAuthorizedChatScope({
    mode: 'preview',
    authenticatedUid: null,
    ticketShopId: GUEST_DEMO_SHOP_ID,
    ticketId: 'btc-0018',
  });
  assert.equal(scope.localStorageKey, 'btc_luna_guest_chat_v1:preview-shop-owner:btc-0018');
});

