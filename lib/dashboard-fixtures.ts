// Clearly labelled demo and test fixtures for Before the Cut queue and ticket previews
import type { ShopProfile, TicketRecord } from '@/lib/types';

export const SHOP_TZ = 'Asia/Kolkata';
// 2026-11-27 14:30 IST (09:00 UTC)
export const FIXED_NOW = new Date('2026-11-27T09:00:00.000Z');

export const SHOP_FIXTURE: Pick<
  ShopProfile,
  'shopId' | 'shopName' | 'shopCode' | 'ownerName' | 'timezone'
> = {
  shopId: 'fixture-shop-uid',
  shopName: 'Meenakshi Tailors',
  shopCode: 'BTC-SHOP-TEST01',
  ownerName: 'Fixture Owner',
  timezone: SHOP_TZ,
};

export const FIXTURE_REVISED_AWAITING_REVIEW: TicketRecord = {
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

export const FIXTURE_READY_DUE_TODAY: TicketRecord = {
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

export const FIXTURE_COMPLETED_TODAY: TicketRecord = {
  ...FIXTURE_READY_DUE_TODAY,
  ticketId: 'tkt-fixture-0003',
  ticketNumber: 'BTC-0003',
  garment: 'Linen trousers',
  status: 'Completed',
  pickupDeadline: '2026-11-27T06:00:00.000Z', // Earlier today, but Completed -> must NOT count as Due today
};

export const FIXTURE_FUTURE_READY: TicketRecord = {
  ...FIXTURE_READY_DUE_TODAY,
  ticketId: 'tkt-fixture-0004',
  ticketNumber: 'BTC-0004',
  garment: 'Bridal lehenga skirt',
  status: 'Ready for work',
  pickupDeadline: '2026-11-29T11:00:00.000Z', // Two days out
};

export const POPULATED_QUEUE: TicketRecord[] = [
  FIXTURE_REVISED_AWAITING_REVIEW,
  FIXTURE_READY_DUE_TODAY,
  FIXTURE_COMPLETED_TODAY,
  FIXTURE_FUTURE_READY,
];
