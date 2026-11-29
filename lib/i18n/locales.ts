import type { DashboardQueueFilter } from '../dashboard-helpers';
import type { TicketStatus } from '../types';

export type AppLocale = 'en-IN' | 'ta-IN';

export const DEFAULT_LOCALE: AppLocale = 'en-IN';
export const LOCALE_STORAGE_KEY = 'btc_ui_locale_v1';

export interface LocaleMetadata {
  code: AppLocale;
  htmlLang: 'en' | 'ta';
  shortLabel: string;
  nativeName: string;
  englishName: string;
  speechLang: string;
  dir: 'ltr';
  fontFamily: string;
}

export const SUPPORTED_LOCALES: readonly AppLocale[] = ['en-IN', 'ta-IN'] as const;

export const LOCALE_METADATA: Record<AppLocale, LocaleMetadata> = {
  'en-IN': {
    code: 'en-IN',
    htmlLang: 'en',
    shortLabel: 'EN',
    nativeName: 'English',
    englishName: 'English (India)',
    speechLang: 'en-IN',
    dir: 'ltr',
    fontFamily: 'var(--font-sans)',
  },
  'ta-IN': {
    code: 'ta-IN',
    htmlLang: 'ta',
    shortLabel: 'தமிழ்',
    nativeName: 'தமிழ்',
    englishName: 'Tamil (India)',
    speechLang: 'ta-IN',
    dir: 'ltr',
    fontFamily: 'var(--font-tamil)',
  },
};

export function isAppLocale(value: unknown): value is AppLocale {
  return value === 'en-IN' || value === 'ta-IN';
}

export function resolveAppLocale(value: unknown): AppLocale {
  if (value === 'ta-IN' || value === 'ta') return 'ta-IN';
  if (value === 'en-IN' || value === 'en') return 'en-IN';
  return DEFAULT_LOCALE;
}

export function normalizeTimezone(timezone: string | undefined): string {
  const candidate = (timezone || '').trim();
  if (!candidate) return 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'Asia/Kolkata';
  }
}

export function formatLocaleDateTime(
  isoString: string | undefined,
  locale: AppLocale,
  timezone?: string
): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const tz = normalizeTimezone(timezone);
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatLocaleTime(
  isoString: string | Date | undefined,
  locale: AppLocale,
  timezone?: string
): string {
  if (!isoString) return '—';
  const date = typeof isoString === 'string' ? new Date(isoString) : isoString;
  if (Number.isNaN(date.getTime())) return typeof isoString === 'string' ? isoString : '—';
  const tz = normalizeTimezone(timezone);
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

export function formatLocalePickupDeadline(
  value: string | undefined,
  locale: AppLocale,
  timezone?: string,
  notSetLabel?: string
): string {
  if (!value || !value.trim()) {
    return notSetLabel ?? (locale === 'ta-IN' ? 'அமைக்கப்படவில்லை' : 'Not set');
  }
  const trimmed = value.trim();
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && /\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return formatLocaleDateTime(parsed.toISOString(), locale, timezone);
  }
  return trimmed;
}

export function formatLocaleNumber(value: number, locale: AppLocale): string {
  try {
    return new Intl.NumberFormat(locale).format(value);
  } catch {
    return String(value);
  }
}

export function getPluralCategory(
  count: number,
  locale: AppLocale
): Intl.LDMLPluralRule {
  try {
    return new Intl.PluralRules(locale).select(count);
  } catch {
    return count === 1 ? 'one' : 'other';
  }
}

export const TICKET_STATUS_LABELS: Record<AppLocale, Record<TicketStatus, string>> = {
  'en-IN': {
    Draft: 'Draft',
    'Awaiting confirmation': 'Awaiting confirmation',
    'Ready for work': 'Ready for work',
    Completed: 'Completed',
    Cancelled: 'Cancelled',
  },
  'ta-IN': {
    Draft: 'வரைவு',
    'Awaiting confirmation': 'உறுதிப்படுத்தல் காத்திருக்கிறது',
    'Ready for work': 'வேலைக்கு தயார்',
    Completed: 'முடிந்தது',
    Cancelled: 'ரத்து செய்யப்பட்டது',
  },
};

export const DASHBOARD_FILTER_LABELS: Record<
  AppLocale,
  Record<DashboardQueueFilter, string>
> = {
  'en-IN': {
    All: 'All statuses',
    'Awaiting confirmation': 'Needs review (Awaiting confirmation)',
    'Due today': 'Due today',
    'Ready for work': 'Ready for work',
    Draft: 'Draft',
    Completed: 'Completed',
    Cancelled: 'Cancelled',
  },
  'ta-IN': {
    All: 'அனைத்து நிலைகளும்',
    'Awaiting confirmation': 'சரிபார்ப்பு தேவை (உறுதிப்படுத்தல் காத்திருக்கிறது)',
    'Due today': 'இன்று ஒப்படைப்பு',
    'Ready for work': 'வேலைக்கு தயார்',
    Draft: 'வரைவு',
    Completed: 'முடிந்தது',
    Cancelled: 'ரத்து செய்யப்பட்டது',
  },
};

export function formatTicketStatusLabel(
  status: TicketStatus,
  locale: AppLocale
): string {
  return TICKET_STATUS_LABELS[locale]?.[status] ?? TICKET_STATUS_LABELS['en-IN'][status];
}

export function formatDashboardFilterLabel(
  filter: DashboardQueueFilter,
  locale: AppLocale
): string {
  return DASHBOARD_FILTER_LABELS[locale]?.[filter] ?? DASHBOARD_FILTER_LABELS['en-IN'][filter];
}
