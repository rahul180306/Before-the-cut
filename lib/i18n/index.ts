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
  type LocaleMetadata,
} from './locales.ts';
import { MESSAGES_EN, type MessageDictionary, type MessageKey } from './messages-en.ts';
import { MESSAGES_TA } from './messages-ta.ts';
import { MESSAGES_HI } from './messages-hi.ts';
import { MESSAGES_TE } from './messages-te.ts';
import { MESSAGES_KN } from './messages-kn.ts';
import { MESSAGES_ML } from './messages-ml.ts';
import { MESSAGES_BN } from './messages-bn.ts';

export type { AppLocale, LocaleMetadata, MessageDictionary, MessageKey };
export {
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
};

export const DICTIONARIES: Record<AppLocale, MessageDictionary> = {
  'en-IN': MESSAGES_EN,
  'ta-IN': MESSAGES_TA,
  'hi-IN': MESSAGES_HI,
  'te-IN': MESSAGES_TE,
  'kn-IN': MESSAGES_KN,
  'ml-IN': MESSAGES_ML,
  'bn-IN': MESSAGES_BN,
};

export function interpolateMessage(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, token: string) => {
    const val = params[token];
    return val === undefined || val === null ? `{${token}}` : String(val);
  });
}

/**
 * Resolves a localized message with safe fallback to English (en-IN) if a key is missing or blank.
 */
export function translate(
  locale: AppLocale,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[locale] ?? MESSAGES_EN;
  const candidate = dict[key];
  const fallback = MESSAGES_EN[key];
  const template =
    typeof candidate === 'string' && candidate.trim().length > 0
      ? candidate
      : typeof fallback === 'string' && fallback.length > 0
        ? fallback
        : String(key);
  return interpolateMessage(template, params);
}

export interface LocaleAuditEntry {
  missingKeys: string[];
  extraKeys: string[];
  mismatchedPlaceholders: Array<{ key: string; en: string[]; actual: string[] }>;
}

/**
 * Pure runtime audit helper used by unit tests to guarantee 100% key parity
 * and matching interpolation placeholders across every supported locale.
 */
export function auditDictionaries(): {
  missingInTa: string[];
  extraInTa: string[];
  mismatchedPlaceholders: Array<{ key: string; en: string[]; ta: string[] }>;
  byLocale: Record<Exclude<AppLocale, 'en-IN'>, LocaleAuditEntry>;
} {
  const enKeys = Object.keys(MESSAGES_EN) as MessageKey[];
  const enSet = new Set<string>(enKeys);

  const extractPlaceholders = (text: string): string[] => {
    const found = new Set<string>();
    for (const match of text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)) {
      if (match[1]) found.add(match[1]);
    }
    return Array.from(found).sort();
  };

  const nonEnLocales = SUPPORTED_LOCALES.filter(
    (code): code is Exclude<AppLocale, 'en-IN'> => code !== 'en-IN'
  );

  const byLocale = {} as Record<Exclude<AppLocale, 'en-IN'>, LocaleAuditEntry>;

  for (const code of nonEnLocales) {
    const dict = DICTIONARIES[code];
    const keys = Object.keys(dict) as MessageKey[];
    const keySet = new Set<string>(keys);

    const missingKeys = enKeys.filter((k) => !keySet.has(k) || !dict[k]?.trim());
    const extraKeys = keys.filter((k) => !enSet.has(k));
    const mismatched: Array<{ key: string; en: string[]; actual: string[] }> = [];

    for (const key of enKeys) {
      const enVars = extractPlaceholders(MESSAGES_EN[key] || '');
      const actualVars = extractPlaceholders(dict[key] || '');
      if (enVars.join(',') !== actualVars.join(',')) {
        mismatched.push({ key, en: enVars, actual: actualVars });
      }
    }

    byLocale[code] = {
      missingKeys,
      extraKeys,
      mismatchedPlaceholders: mismatched,
    };
  }

  const taAudit = byLocale['ta-IN'];
  return {
    missingInTa: taAudit.missingKeys,
    extraInTa: taAudit.extraKeys,
    mismatchedPlaceholders: taAudit.mismatchedPlaceholders.map((m) => ({
      key: m.key,
      en: m.en,
      ta: m.actual,
    })),
    byLocale,
  };
}
