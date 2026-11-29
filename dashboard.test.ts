import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeDashboardSummary,
  filterDashboardTickets,
  getTicketActionMeta,
  getTicketDeadlineMeta,
  isPickupDueToday,
} from './lib/dashboard-helpers.ts';
import type { TicketRecord } from './lib/types.ts';

// Clearly labelled test fixtures for Before the Cut dashboard verification
const SHOP_TZ = 'Asia/Kolkata';
// 2026-11-27 14:30 IST (09:00 UTC)
const FIXED_NOW = new Date('2026-11-27T09:00:00.000Z');

const FIXTURE_REVISED_AWAITING_REVIEW: TicketRecord = {
  ticketId: 'tkt-fixture-0001',
  shopId: 'fixture-shop-uid',
  ticketNumber: 'BTC-0001',
  customerName: '',
  customerReference: 'Slip #14 · Meenakshi',
  garment: 'Silk saree blouse',
  status: 'Awaiting confirmation',
  ownerLanguage: 'en',
  customerLanguage: 'en',
  latestInstructionSummary: 'Silk saree blouse · Shorten sleeves · 1/4 inch · Fold only, do not cut',
  latestConfirmedInstruction: '',
  latestFields: {
    garment: 'Silk saree blouse',
    alteration: 'Shorten sleeves',
    measurement: '1/4',
    unit: 'inch',
    method: 'Fold only, do not cut',
    pickupDeadline: '2026-11-27T12:00:00.000Z', // 5:30 PM IST (Due today)
    preservedPhrases: ['quarter inch', 'fold only, do not cut'],
    notes: '',
  },
  latestRevisionNumber: 2,
  confirmedRevisionNumber: 0,
  instructionAt: '2026-11-27T04:15:00.000Z',
  pickupDeadline: '2026-11-27T12:00:00.000Z',
  createdAt: '2026-11-27T03:30:00.000Z',
  updatedAt: '2026-11-27T04:15:00.000Z',
};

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
    pickupDeadline: '2026-11-27T13:30:00.000Z', // 7:00 PM IST (Due today)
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

const FIXTURE_COMPLETED_TODAY: TicketRecord = {
  ...FIXTURE_READY_DUE_TODAY,
  ticketId: 'tkt-fixture-0003',
  ticketNumber: 'BTC-0003',
  garment: 'Linen trousers',
  status: 'Completed',
  pickupDeadline: '2026-11-27T06:00:00.000Z', // Earlier today, but Completed -> must NOT count as Due today
};

const FIXTURE_FUTURE_READY: TicketRecord = {
  ...FIXTURE_READY_DUE_TODAY,
  ticketId: 'tkt-fixture-0004',
  ticketNumber: 'BTC-0004',
  garment: 'Bridal lehenga skirt',
  status: 'Ready for work',
  pickupDeadline: '2026-11-29T11:00:00.000Z', // Two days out
};

const POPULATED_QUEUE: TicketRecord[] = [
  FIXTURE_REVISED_AWAITING_REVIEW,
  FIXTURE_READY_DUE_TODAY,
  FIXTURE_COMPLETED_TODAY,
  FIXTURE_FUTURE_READY,
];

test('empty shop fixture produces zero summary counts', () => {
  const summary = computeDashboardSummary([], SHOP_TZ, FIXED_NOW);
  assert.deepEqual(summary, {
    total: 0,
    needsReview: 0,
    dueToday: 0,
    readyForWork: 0,
    draft: 0,
    completed: 0,
    cancelled: 0,
  });
});

test('populated queue summary counts Needs review, Due today (unfinished in shop timezone), and Ready for work accurately', () => {
  const summary = computeDashboardSummary(POPULATED_QUEUE, SHOP_TZ, FIXED_NOW);
  assert.equal(summary.total, 4);
  assert.equal(summary.needsReview, 1); // BTC-0001
  assert.equal(summary.dueToday, 2); // BTC-0001 + BTC-0002 (BTC-0003 is Completed so excluded)
  assert.equal(summary.readyForWork, 2); // BTC-0002 + BTC-0004
  assert.equal(summary.completed, 1); // BTC-0003
  assert.equal(summary.cancelled, 0);
});

test('cancelled orders are excluded from active counts, Due today, Past due, and default All queue, and appear in Cancelled filter', () => {
  const cancelledOverdueTicket: TicketRecord = {
    ...FIXTURE_READY_DUE_TODAY,
    ticketId: 'tkt-fixture-0005',
    ticketNumber: 'BTC-0005',
    garment: 'Cancelled silk kurta',
    status: 'Cancelled',
    cancelledFromStatus: 'Ready for work',
    cancelledAt: '2026-11-27T08:00:00.000Z',
    cancelReason: 'Customer changed mind',
    pickupDeadline: '2026-11-25T10:00:00.000Z', // Past due date — must NOT look overdue when Cancelled
  };

  const cancelledDueTodayTicket: TicketRecord = {
    ...FIXTURE_REVISED_AWAITING_REVIEW,
    ticketId: 'tkt-fixture-0006',
    ticketNumber: 'BTC-0006',
    garment: 'Cancelled velvet blouse',
    status: 'Cancelled',
    cancelledFromStatus: 'Awaiting confirmation',
    cancelledAt: '2026-11-27T08:15:00.000Z',
    pickupDeadline: '2026-11-27T12:00:00.000Z', // Today — must NOT count in Due today or Needs review
  };

  const queueWithCancelled = [
    ...POPULATED_QUEUE,
    cancelledOverdueTicket,
    cancelledDueTodayTicket,
  ];

  const summary = computeDashboardSummary(queueWithCancelled, SHOP_TZ, FIXED_NOW);
  assert.equal(summary.total, 4); // Still only 4 active/completed tickets
  assert.equal(summary.needsReview, 1);
  assert.equal(summary.dueToday, 2);
  assert.equal(summary.readyForWork, 2);
  assert.equal(summary.completed, 1);
  assert.equal(summary.cancelled, 2);

  // Cancelled tickets never look overdue or due today
  const overdueMeta = getTicketDeadlineMeta(cancelledOverdueTicket, SHOP_TZ, FIXED_NOW);
  assert.equal(overdueMeta.isOverdue, false);
  assert.equal(overdueMeta.isDueToday, false);
  assert.equal(overdueMeta.urgencyLabel, null);

  const todayMeta = getTicketDeadlineMeta(cancelledDueTodayTicket, SHOP_TZ, FIXED_NOW);
  assert.equal(todayMeta.isOverdue, false);
  assert.equal(todayMeta.isDueToday, false);
  assert.equal(todayMeta.urgencyLabel, null);

  // Default All view & Due today view hide cancelled tickets
  const allActive = filterDashboardTickets(queueWithCancelled, 'All', '', SHOP_TZ, FIXED_NOW);
  assert.equal(
    allActive.some((t) => t.status === 'Cancelled'),
    false
  );
  assert.equal(allActive.length, 4);

  const dueTodayRows = filterDashboardTickets(queueWithCancelled, 'Due today', '', SHOP_TZ, FIXED_NOW);
  assert.deepEqual(
    dueTodayRows.map((t) => t.ticketNumber),
    ['BTC-0001', 'BTC-0002']
  );

  // Cancelled filter shows only cancelled tickets with accurate link and label
  const cancelledRows = filterDashboardTickets(queueWithCancelled, 'Cancelled', '', SHOP_TZ, FIXED_NOW);
  assert.deepEqual(
    cancelledRows.map((t) => t.ticketNumber),
    ['BTC-0005', 'BTC-0006']
  );

  const actionMeta = getTicketActionMeta(cancelledOverdueTicket);
  assert.equal(actionMeta.label, 'Open ticket');
  assert.equal(actionMeta.isChangedAwaitingReview, false);
  assert.equal(actionMeta.revisionLabel, 'Cancelled · Rev 1');
  assert.equal(actionMeta.href, '/tickets/tkt-fixture-0005');
});

test('shop timezone local date boundary handles IST vs UTC correctly for Due today', () => {
  // 2026-11-26 20:00 UTC is 2026-11-27 01:30 IST (same local date as FIXED_NOW in Asia/Kolkata)
  assert.equal(isPickupDueToday('2026-11-26T20:00:00.000Z', 'Asia/Kolkata', FIXED_NOW), true);
  // Same instant in UTC is 2026-11-26 != 2026-11-27
  assert.equal(isPickupDueToday('2026-11-26T20:00:00.000Z', 'UTC', FIXED_NOW), false);
});

test('revised ticket awaiting review produces Changed · Rev 2 label and Review change link to ticket detail', () => {
  const action = getTicketActionMeta(FIXTURE_REVISED_AWAITING_REVIEW);
  assert.equal(action.isChangedAwaitingReview, true);
  assert.equal(action.revisionLabel, 'Changed · Rev 2');
  assert.equal(action.label, 'Review change');
  assert.equal(action.href, '/tickets/tkt-fixture-0001');

  const deadline = getTicketDeadlineMeta(FIXTURE_REVISED_AWAITING_REVIEW, SHOP_TZ, FIXED_NOW);
  assert.equal(deadline.hasPickup, true);
  assert.equal(deadline.isDueToday, true);
  assert.equal(deadline.urgencyLabel, 'Due today');
});

test('summary filters, search, and no-results search work on the same queue', () => {
  const needsReviewRows = filterDashboardTickets(
    POPULATED_QUEUE,
    'Awaiting confirmation',
    '',
    SHOP_TZ,
    FIXED_NOW
  );
  assert.deepEqual(
    needsReviewRows.map((t) => t.ticketNumber),
    ['BTC-0001']
  );

  const dueTodayRows = filterDashboardTickets(
    POPULATED_QUEUE,
    'Due today',
    '',
    SHOP_TZ,
    FIXED_NOW
  );
  assert.deepEqual(
    dueTodayRows.map((t) => t.ticketNumber),
    ['BTC-0001', 'BTC-0002']
  );

  const readyRows = filterDashboardTickets(
    POPULATED_QUEUE,
    'Ready for work',
    '',
    SHOP_TZ,
    FIXED_NOW
  );
  assert.deepEqual(
    readyRows.map((t) => t.ticketNumber),
    ['BTC-0002', 'BTC-0004']
  );

  const searchBlouse = filterDashboardTickets(
    POPULATED_QUEUE,
    'All',
    'fold only',
    SHOP_TZ,
    FIXED_NOW
  );
  assert.deepEqual(
    searchBlouse.map((t) => t.ticketNumber),
    ['BTC-0001']
  );

  const searchNoResults = filterDashboardTickets(
    POPULATED_QUEUE,
    'All',
    'velvet sherwani',
    SHOP_TZ,
    FIXED_NOW
  );
  assert.equal(searchNoResults.length, 0);
});
