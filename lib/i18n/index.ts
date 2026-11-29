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

/**
 * Pure runtime audit helper used by unit tests to guarantee 100% key parity and matching placeholders.
 */
export function auditDictionaries(): {
  missingInTa: string[];
  extraInTa: string[];
  mismatchedPlaceholders: Array<{ key: string; en: string[]; ta: string[] }>;
} {
  const enKeys = Object.keys(MESSAGES_EN) as MessageKey[];
  const taKeys = Object.keys(MESSAGES_TA) as MessageKey[];
  const enSet = new Set<string>(enKeys);
  const taSet = new Set<string>(taKeys);

  const missingInTa = enKeys.filter((k) => !taSet.has(k) || !MESSAGES_TA[k]?.trim());
  const extraInTa = taKeys.filter((k) => !enSet.has(k));

  const extractPlaceholders = (text: string): string[] => {
    const found = new Set<string>();
    for (const match of text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)) {
      if (match[1]) found.add(match[1]);
    }
    return Array.from(found).sort();
  };

  const mismatchedPlaceholders: Array<{ key: string; en: string[]; ta: string[] }> = [];
  for (const key of enKeys) {
    const enVars = extractPlaceholders(MESSAGES_EN[key] || '');
    const taVars = extractPlaceholders(MESSAGES_TA[key] || '');
    if (enVars.join(',') !== taVars.join(',')) {
      mismatchedPlaceholders.push({ key, en: enVars, ta: taVars });
    }
  }

  return { missingInTa, extraInTa, mismatchedPlaceholders };
}
