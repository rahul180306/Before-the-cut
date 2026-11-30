import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DICTIONARIES, auditDictionaries, translate } from './lib/i18n/index.ts';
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
  type AppLocale,
} from './lib/i18n/locales.ts';
import { MESSAGES_EN, type MessageKey } from './lib/i18n/messages-en.ts';

const EXPECTED_LOCALES: AppLocale[] = [
  'en-IN',
  'ta-IN',
  'hi-IN',
  'te-IN',
  'kn-IN',
  'ml-IN',
  'bn-IN',
];

const SCRIPT_REGEX_BY_LOCALE: Record<Exclude<AppLocale, 'en-IN'>, RegExp> = {
  'ta-IN': /[\u0B80-\u0BFF]/, // Tamil
  'hi-IN': /[\u0900-\u097F]/, // Devanagari
  'te-IN': /[\u0C00-\u0C7F]/, // Telugu
  'kn-IN': /[\u0C80-\u0CFF]/, // Kannada
  'ml-IN': /[\u0D00-\u0D7F]/, // Malayalam
  'bn-IN': /[\u0980-\u09FF]/, // Bengali
};

test('All 7 interface dictionaries have exact key parity and zero missing or mismatched placeholders', () => {
  const audit = auditDictionaries();
  assert.deepEqual(audit.missingInTa, []);
  assert.deepEqual(audit.extraInTa, []);
  assert.deepEqual(audit.mismatchedPlaceholders, []);

  const enKeys = Object.keys(MESSAGES_EN);
  assert.ok(enKeys.length > 150, `Expected >150 message keys, found ${enKeys.length}`);

  for (const locale of EXPECTED_LOCALES) {
    if (locale === 'en-IN') continue;
    const entry = audit.byLocale[locale];
    assert.ok(entry, `Missing audit entry for ${locale}`);
    assert.deepEqual(entry.missingKeys, [], `${locale} has missing keys`);
    assert.deepEqual(entry.extraKeys, [], `${locale} has extra keys`);
    assert.deepEqual(
      entry.mismatchedPlaceholders,
      [],
      `${locale} has mismatched placeholders`
    );
    assert.equal(
      Object.keys(DICTIONARIES[locale]).length,
      enKeys.length,
      `${locale} key count mismatch`
    );
  }
});

test('Every Indic dictionary genuinely translates keys into its own script rather than shipping mostly English', () => {
  const allKeys = Object.keys(MESSAGES_EN) as MessageKey[];
  for (const [locale, regex] of Object.entries(SCRIPT_REGEX_BY_LOCALE) as Array<
    [Exclude<AppLocale, 'en-IN'>, RegExp]
  >) {
    const dict = DICTIONARIES[locale];
    let nativeCount = 0;
    const nonNative: string[] = [];

    for (const key of allKeys) {
      const value = dict[key];
      assert.equal(typeof value, 'string', `${locale}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${locale}.${key} must be non-empty`);
      if (regex.test(value)) {
        nativeCount += 1;
      } else {
        nonNative.push(`${key}=${value}`);
      }
    }

    const ratio = nativeCount / allKeys.length;
    assert.ok(
      ratio >= 0.95,
      `${locale} native-script coverage too low: ${(ratio * 100).toFixed(1)}% (non-native: ${nonNative.slice(0, 10).join(', ')})`
    );
  }
});

test('translate interpolates placeholders across all 7 languages and falls back cleanly on unknown keys', () => {
  assert.equal(
    translate('en-IN', 'dashboard.showingCount', { shown: 3, total: 10 }),
    'Showing 3 of 10 tickets'
  );
  assert.equal(
    translate('ta-IN', 'dashboard.showingCount', { shown: 3, total: 10 }),
    'மொத்த 10 டிக்கெட்டுகளில் 3 காட்டப்படுகின்றன'
  );

  for (const locale of EXPECTED_LOCALES) {
    const rendered = translate(locale, 'dashboard.showingCount', { shown: 4, total: 12 });
    assert.ok(rendered.includes('4') && rendered.includes('12'), `${locale} failed interpolation`);
    assert.ok(!rendered.includes('{shown}') && !rendered.includes('{total}'));

    const revRendered = translate(locale, 'ticketDetail.confirmRevision', { rev: 2 });
    assert.ok(revRendered.includes('2') && !revRendered.includes('{rev}'));
  }

  // Unknown key fallback returns key string safely without throwing
  assert.equal(
    translate('hi-IN', 'nonexistent.key' as MessageKey),
    'nonexistent.key'
  );
});

test('locale metadata, resolution, native labels, and timezone normalization work safely for all 7 languages', () => {
  assert.equal(DEFAULT_LOCALE, 'en-IN');
  assert.deepEqual([...SUPPORTED_LOCALES], EXPECTED_LOCALES);

  const expectedNative: Record<AppLocale, string> = {
    'en-IN': 'English',
    'ta-IN': 'தமிழ்',
    'hi-IN': 'हिन्दी',
    'te-IN': 'తెలుగు',
    'kn-IN': 'ಕನ್ನಡ',
    'ml-IN': 'മലയാളം',
    'bn-IN': 'বাংলা',
  };

  for (const locale of EXPECTED_LOCALES) {
    const meta = LOCALE_METADATA[locale];
    assert.equal(isAppLocale(locale), true);
    assert.equal(meta.nativeName, expectedNative[locale]);
    assert.ok(meta.htmlLang.length === 2);
    assert.ok(meta.fontFamily.length > 0);
    assert.equal(resolveAppLocale(locale), locale);
    assert.equal(resolveAppLocale(meta.htmlLang), locale);
  }

  assert.equal(isAppLocale('fr-FR'), false);
  assert.equal(resolveAppLocale('invalid'), 'en-IN');
  assert.equal(resolveAppLocale(null), 'en-IN');

  assert.equal(normalizeTimezone('Asia/Kolkata'), 'Asia/Kolkata');
  assert.equal(normalizeTimezone('Invalid/Zone'), 'Asia/Kolkata');
  assert.equal(normalizeTimezone(''), 'Asia/Kolkata');
});

test('Intl date, time, number, plural, and status/filter formatters work across all 7 locales without altering raw customer text', () => {
  // 2026-11-27T12:00:00Z = 5:30 PM IST
  const iso = '2026-11-27T12:00:00.000Z';

  const enTime = formatLocaleTime(iso, 'en-IN', 'Asia/Kolkata');
  assert.match(enTime, /5:30/i);

  for (const locale of EXPECTED_LOCALES) {
    const dt = formatLocaleDateTime(iso, locale, 'Asia/Kolkata');
    assert.ok(dt.length > 0 && dt !== '—', `${locale} dateTime empty`);

    const tm = formatLocaleTime(iso, locale, 'Asia/Kolkata');
    assert.ok(tm.length > 0 && tm !== '—', `${locale} time empty`);

    const emptyPickup = formatLocalePickupDeadline('', locale, 'Asia/Kolkata');
    assert.ok(emptyPickup.length > 0, `${locale} empty pickup fallback empty`);
    if (locale !== 'en-IN') {
      assert.notEqual(emptyPickup, 'Not set', `${locale} empty pickup should be localized`);
    }

    // Raw customer deadline text is NEVER auto-translated
    assert.equal(
      formatLocalePickupDeadline('Friday evening', locale, 'Asia/Kolkata'),
      'Friday evening'
    );

    const num = formatLocaleNumber(12, locale);
    assert.ok(num.length > 0);

    const p1 = getPluralCategory(1, locale);
    const p5 = getPluralCategory(5, locale);
    assert.ok(['one', 'other', 'zero', 'two', 'few', 'many'].includes(p1));
    assert.ok(['one', 'other', 'zero', 'two', 'few', 'many'].includes(p5));

    // Status & filter labels localized while stored enum remains canonical English
    const readyLabel = formatTicketStatusLabel('Ready for work', locale);
    const dueTodayLabel = formatDashboardFilterLabel('Due today', locale);
    assert.ok(readyLabel.length > 0);
    assert.ok(dueTodayLabel.length > 0);
    if (locale !== 'en-IN') {
      assert.notEqual(readyLabel, 'Ready for work', `${locale} status should be localized`);
      assert.notEqual(dueTodayLabel, 'Due today', `${locale} filter should be localized`);
    }
  }
});

test('LanguageSwitcher dropdown, LocaleProvider persistence, and Indic typography CSS rules are wired properly', () => {
  const root = process.cwd();
  const switcherSrc = fs.readFileSync(path.join(root, 'components/LanguageSwitcher.tsx'), 'utf8');
  const providerSrc = fs.readFileSync(path.join(root, 'components/LocaleProvider.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');

  // Accessible listbox dropdown semantics + keyboard support
  assert.match(switcherSrc, /aria-haspopup="listbox"/);
  assert.match(switcherSrc, /aria-expanded=\{open\}/);
  assert.match(switcherSrc, /role="listbox"/);
  assert.match(switcherSrc, /role="option"/);
  assert.match(switcherSrc, /aria-selected=\{isSelected\}/);
  assert.match(switcherSrc, /case 'ArrowDown':/);
  assert.match(switcherSrc, /case 'ArrowUp':/);
  assert.match(switcherSrc, /case 'Home':/);
  assert.match(switcherSrc, /case 'End':/);
  assert.match(switcherSrc, /case 'Escape':/);
  assert.match(switcherSrc, /meta\.nativeName/);
  assert.match(switcherSrc, /max-w-\[calc\(100vw-1\.5rem\)\]/);

  // Persistence + <html lang> & data-ui-locale sync
  assert.match(providerSrc, /LOCALE_STORAGE_KEY/);
  assert.match(providerSrc, /window\.localStorage\.setItem/);
  assert.match(providerSrc, /document\.documentElement\.lang/);
  assert.match(providerSrc, /data-ui-locale/);

  // Script-capable typography rules for all 6 Indic locales
  for (const locale of ['ta-IN', 'hi-IN', 'te-IN', 'kn-IN', 'ml-IN', 'bn-IN']) {
    assert.ok(
      cssSrc.includes(`data-ui-locale="${locale}"`),
      `globals.css missing typography rule for ${locale}`
    );
  }
});
