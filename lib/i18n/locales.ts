import type { DashboardQueueFilter } from '../dashboard-helpers';
import type { TicketStatus } from '../types';

export type AppLocale =
  | 'en-IN'
  | 'ta-IN'
  | 'hi-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'ml-IN'
  | 'bn-IN';

export const DEFAULT_LOCALE: AppLocale = 'en-IN';
export const LOCALE_STORAGE_KEY = 'btc_ui_locale_v1';

export interface LocaleMetadata {
  code: AppLocale;
  htmlLang: 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml' | 'bn';
  shortLabel: string;
  nativeName: string;
  englishName: string;
  speechLang: string;
  dir: 'ltr';
  fontFamily: string;
}

export const SUPPORTED_LOCALES: readonly AppLocale[] = [
  'en-IN',
  'ta-IN',
  'hi-IN',
  'te-IN',
  'kn-IN',
  'ml-IN',
  'bn-IN',
] as const;

const SUPPORTED_LOCALE_SET: ReadonlySet<string> = new Set(SUPPORTED_LOCALES);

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
  'hi-IN': {
    code: 'hi-IN',
    htmlLang: 'hi',
    shortLabel: 'हिन्दी',
    nativeName: 'हिन्दी',
    englishName: 'Hindi (India)',
    speechLang: 'hi-IN',
    dir: 'ltr',
    fontFamily: 'var(--font-devanagari)',
  },
  'te-IN': {
    code: 'te-IN',
    htmlLang: 'te',
    shortLabel: 'తెలుగు',
    nativeName: 'తెలుగు',
    englishName: 'Telugu (India)',
    speechLang: 'te-IN',
    dir: 'ltr',
    fontFamily: 'var(--font-telugu)',
  },
  'kn-IN': {
    code: 'kn-IN',
    htmlLang: 'kn',
    shortLabel: 'ಕನ್ನಡ',
    nativeName: 'ಕನ್ನಡ',
    englishName: 'Kannada (India)',
    speechLang: 'kn-IN',
    dir: 'ltr',
    fontFamily: 'var(--font-kannada)',
  },
  'ml-IN': {
    code: 'ml-IN',
    htmlLang: 'ml',
    shortLabel: 'മലയാളം',
    nativeName: 'മലയാളം',
    englishName: 'Malayalam (India)',
    speechLang: 'ml-IN',
    dir: 'ltr',
    fontFamily: 'var(--font-malayalam)',
  },
  'bn-IN': {
    code: 'bn-IN',
    htmlLang: 'bn',
    shortLabel: 'বাংলা',
    nativeName: 'বাংলা',
    englishName: 'Bengali (India)',
    speechLang: 'bn-IN',
    dir: 'ltr',
    fontFamily: 'var(--font-bengali)',
  },
};

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && SUPPORTED_LOCALE_SET.has(value);
}

export function resolveAppLocale(value: unknown): AppLocale {
  if (typeof value !== 'string') return DEFAULT_LOCALE;
  const trimmed = value.trim();
  if (isAppLocale(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  if (lower === 'ta' || lower.startsWith('ta-')) return 'ta-IN';
  if (lower === 'hi' || lower.startsWith('hi-')) return 'hi-IN';
  if (lower === 'te' || lower.startsWith('te-')) return 'te-IN';
  if (lower === 'kn' || lower.startsWith('kn-')) return 'kn-IN';
  if (lower === 'ml' || lower.startsWith('ml-')) return 'ml-IN';
  if (lower === 'bn' || lower.startsWith('bn-')) return 'bn-IN';
  if (lower === 'en' || lower.startsWith('en-')) return 'en-IN';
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

const NOT_SET_LABELS: Record<AppLocale, string> = {
  'en-IN': 'Not set',
  'ta-IN': 'அமைக்கப்படவில்லை',
  'hi-IN': 'तय नहीं',
  'te-IN': 'సెట్ చేయబడలేదు',
  'kn-IN': 'ನಿಗದಿಪಡಿಸಲಾಗಿಲ್ಲ',
  'ml-IN': 'സെറ്റ് ചെയ്തിട്ടില്ല',
  'bn-IN': 'নির্ধারিত নয়',
};

export function formatLocalePickupDeadline(
  value: string | undefined,
  locale: AppLocale,
  timezone?: string,
  notSetLabel?: string
): string {
  if (!value || !value.trim()) {
    return notSetLabel ?? NOT_SET_LABELS[locale] ?? NOT_SET_LABELS['en-IN'];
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
  'hi-IN': {
    Draft: 'ड्राफ्ट',
    'Awaiting confirmation': 'पुष्टि की प्रतीक्षा',
    'Ready for work': 'काम के लिए तैयार',
    Completed: 'पूरा हुआ',
    Cancelled: 'रद्द किया गया',
  },
  'te-IN': {
    Draft: 'ముసాయిదా',
    'Awaiting confirmation': 'నిర్ధారణ కోసం వేచి ఉంది',
    'Ready for work': 'పనికి సిద్ధం',
    Completed: 'పూర్తయింది',
    Cancelled: 'రద్దు చేయబడింది',
  },
  'kn-IN': {
    Draft: 'ಕರಡು',
    'Awaiting confirmation': 'ದೃಢೀಕರಣಕ್ಕಾಗಿ ಕಾಯುತ್ತಿದೆ',
    'Ready for work': 'ಕೆಲಸಕ್ಕೆ ಸಿದ್ಧ',
    Completed: 'ಪೂರ್ಣಗೊಂಡಿದೆ',
    Cancelled: 'ರದ್ದುಗೊಂಡಿದೆ',
  },
  'ml-IN': {
    Draft: 'ഡ്രാഫ്റ്റ്',
    'Awaiting confirmation': 'സ്ഥിരീകരണം കാത്തിരിക്കുന്നു',
    'Ready for work': 'ജോലിക്ക് തയ്യാറാണ്',
    Completed: 'പൂർത്തിയായി',
    Cancelled: 'റദ്ദാക്കി',
  },
  'bn-IN': {
    Draft: 'খসড়া',
    'Awaiting confirmation': 'নিশ্চিতকরণের অপেক্ষায়',
    'Ready for work': 'কাজের জন্য প্রস্তুত',
    Completed: 'সম্পন্ন',
    Cancelled: 'বাতিল',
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
  'hi-IN': {
    All: 'सभी स्थितियाँ',
    'Awaiting confirmation': 'समीक्षा आवश्यक (पुष्टि की प्रतीक्षा)',
    'Due today': 'आज डिलीवरी',
    'Ready for work': 'काम के लिए तैयार',
    Draft: 'ड्राफ्ट',
    Completed: 'पूरा हुआ',
    Cancelled: 'रद्द किया गया',
  },
  'te-IN': {
    All: 'అన్ని స్థితులు',
    'Awaiting confirmation': 'సమీక్ష అవసరం (నిర్ధారణ కోసం వేచి ఉంది)',
    'Due today': 'ఈరోజు గడువు',
    'Ready for work': 'పనికి సిద్ధం',
    Draft: 'ముసాయిదా',
    Completed: 'పూర్తయింది',
    Cancelled: 'రద్దు చేయబడింది',
  },
  'kn-IN': {
    All: 'ಎಲ್ಲಾ ಸ್ಥಿತಿಗಳು',
    'Awaiting confirmation': 'ಪರಿಶೀಲನೆ ಅಗತ್ಯ (ದೃಢೀಕರಣಕ್ಕಾಗಿ ಕಾಯುತ್ತಿದೆ)',
    'Due today': 'ಇಂದು ನೀಡಬೇಕಾದವು',
    'Ready for work': 'ಕೆಲಸಕ್ಕೆ ಸಿದ್ಧ',
    Draft: 'ಕರಡು',
    Completed: 'ಪೂರ್ಣಗೊಂಡಿದೆ',
    Cancelled: 'ರದ್ದುಗೊಂಡಿದೆ',
  },
  'ml-IN': {
    All: 'എല്ലാ നിലകളും',
    'Awaiting confirmation': 'പരിശോധന ആവശ്യമാണ് (സ്ഥിരീകരണം കാത്തിരിക്കുന്നു)',
    'Due today': 'ഇന്ന് നൽകേണ്ടവ',
    'Ready for work': 'ജോലിക്ക് തയ്യാറാണ്',
    Draft: 'ഡ്രാഫ്റ്റ്',
    Completed: 'പൂർത്തിയായി',
    Cancelled: 'റദ്ദാക്കി',
  },
  'bn-IN': {
    All: 'সব অবস্থা',
    'Awaiting confirmation': 'পর্যালোচনা প্রয়োজন (নিশ্চিতকরণের অপেক্ষায়)',
    'Due today': 'আজ ডেলিভারি',
    'Ready for work': 'কাজের জন্য প্রস্তুত',
    Draft: 'খসড়া',
    Completed: 'সম্পন্ন',
    Cancelled: 'বাতিল',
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
