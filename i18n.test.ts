import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditDictionaries, translate } from './lib/i18n/index.ts';
import {
  DEFAULT_LOCALE,
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
  formatDashboardFilterLabel,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatLocalePickupDeadline,
  formatLocaleTime,
  formatTicketStatusLabel,
  getPluralCategory,
  isAppLocale,
  normalizeTimezone,
  resolveAppLocale,
} from './lib/i18n/locales.ts';
import { MESSAGES_EN, type MessageKey } from './lib/i18n/messages-en.ts';
import { MESSAGES_TA } from './lib/i18n/messages-ta.ts';

test('English and Tamil dictionaries have exact key parity with zero missing or mismatched placeholders', () => {
  const audit = auditDictionaries();
  assert.deepEqual(audit.missingInTa, []);
  assert.deepEqual(audit.extraInTa, []);
  assert.deepEqual(audit.mismatchedPlaceholders, []);
  assert.equal(Object.keys(MESSAGES_EN).length, Object.keys(MESSAGES_TA).length);
  assert.ok(Object.keys(MESSAGES_EN).length > 100);
});

test('translate interpolates placeholders and falls back cleanly to English when key is missing in target locale', () => {
  assert.equal(
    translate('en-IN', 'dashboard.showingCount', { shown: 3, total: 10 }),
    'Showing 3 of 10 tickets'
  );
  assert.equal(
    translate('ta-IN', 'dashboard.showingCount', { shown: 3, total: 10 }),
    'மொத்த 10 டிக்கெட்டுகளில் 3 காட்டப்படுகின்றன'
  );

  // Unknown key fallback returns key string safely without throwing
  assert.equal(
    translate('ta-IN', 'nonexistent.key' as MessageKey),
    'nonexistent.key'
  );
});

test('locale metadata, resolution, and timezone normalization work safely', () => {
  assert.equal(DEFAULT_LOCALE, 'en-IN');
  assert.deepEqual([...SUPPORTED_LOCALES], ['en-IN', 'ta-IN']);
  assert.equal(LOCALE_METADATA['en-IN'].htmlLang, 'en');
  assert.equal(LOCALE_METADATA['ta-IN'].htmlLang, 'ta');
  assert.equal(LOCALE_METADATA['ta-IN'].shortLabel, 'தமிழ்');

  assert.equal(isAppLocale('en-IN'), true);
  assert.equal(isAppLocale('ta-IN'), true);
  assert.equal(isAppLocale('fr-FR'), false);

  assert.equal(resolveAppLocale('ta'), 'ta-IN');
  assert.equal(resolveAppLocale('ta-IN'), 'ta-IN');
  assert.equal(resolveAppLocale('en'), 'en-IN');
  assert.equal(resolveAppLocale('invalid'), 'en-IN');

  assert.equal(normalizeTimezone('Asia/Kolkata'), 'Asia/Kolkata');
  assert.equal(normalizeTimezone('Invalid/Zone'), 'Asia/Kolkata');
  assert.equal(normalizeTimezone(''), 'Asia/Kolkata');
});

test('Intl date, time, number, plural, and status formatters respect shop timezone and locale', () => {
  // 2026-11-27T12:00:00Z = 5:30 PM IST
  const iso = '2026-11-27T12:00:00.000Z';

  const enTime = formatLocaleTime(iso, 'en-IN', 'Asia/Kolkata');
  assert.match(enTime, /5:30/i);

  const taDateTime = formatLocaleDateTime(iso, 'ta-IN', 'Asia/Kolkata');
  assert.ok(taDateTime.length > 0 && taDateTime !== '—');

  // Empty pickup deadline uses localized fallback
  assert.equal(formatLocalePickupDeadline('', 'en-IN', 'Asia/Kolkata'), 'Not set');
  assert.equal(formatLocalePickupDeadline('', 'ta-IN', 'Asia/Kolkata'), 'அமைக்கப்படவில்லை');

  // Non-ISO raw customer deadline string is preserved untouched
  assert.equal(
    formatLocalePickupDeadline('Friday evening', 'ta-IN', 'Asia/Kolkata'),
    'Friday evening'
  );

  // Numbers & plurals
  assert.equal(formatLocaleNumber(12, 'en-IN'), '12');
  assert.equal(getPluralCategory(1, 'en-IN'), 'one');
  assert.equal(getPluralCategory(2, 'en-IN'), 'other');
  assert.equal(getPluralCategory(1, 'ta-IN'), 'one');
  assert.equal(getPluralCategory(5, 'ta-IN'), 'other');

  // Status & filter labels localized while stored enum remains canonical English
  assert.equal(formatTicketStatusLabel('Ready for work', 'en-IN'), 'Ready for work');
  assert.equal(formatTicketStatusLabel('Ready for work', 'ta-IN'), 'வேலைக்கு தயார்');
  assert.equal(formatDashboardFilterLabel('Due today', 'ta-IN'), 'இன்று ஒப்படைப்பு');
});
