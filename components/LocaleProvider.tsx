"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  DEFAULT_LOCALE,
  LOCALE_METADATA,
  formatDashboardFilterLabel,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatLocalePickupDeadline,
  formatLocaleTime,
  formatTicketStatusLabel,
  getPluralCategory,
  isAppLocale,
  translate,
  type AppLocale,
  type LocaleMetadata,
  type MessageKey,
} from '@/lib/i18n';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locales';
import type { DashboardQueueFilter } from '@/lib/dashboard-helpers';
import type { TicketStatus } from '@/lib/types';

interface LocaleContextValue {
  locale: AppLocale;
  meta: LocaleMetadata;
  setLocale: (next: AppLocale) => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  formatDateTime: (iso: string | undefined, timezone?: string) => string;
  formatTime: (iso: string | Date | undefined, timezone?: string) => string;
  formatNumber: (value: number) => string;
  formatPickupDeadline: (value: string | undefined, timezone?: string) => string;
  formatStatus: (status: TicketStatus) => string;
  formatFilter: (filter: DashboardQueueFilter) => string;
  pluralRule: (count: number) => Intl.LDMLPluralRule;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

function readPersistedLocale(): AppLocale | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isAppLocale(raw)) return raw;
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return null;
}

function persistLocale(locale: AppLocale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage write errors
  }
}

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(DEFAULT_LOCALE);

  // Hydrate persisted choice on mount without causing SSR hydration mismatch
  useEffect(() => {
    const saved = readPersistedLocale();
    if (saved && saved !== DEFAULT_LOCALE) {
      const id = window.setTimeout(() => setLocaleState(saved), 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, []);

  // Sync <html lang> and data-ui-locale for Tamil shaping and screen readers
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const meta = LOCALE_METADATA[locale];
    document.documentElement.lang = meta.htmlLang;
    document.documentElement.setAttribute('data-ui-locale', locale);
  }, [locale]);

  // Keep multiple open tabs aligned if user switches UI language in another tab
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY && isAppLocale(event.newValue)) {
        setLocaleState(event.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setLocale = useCallback((next: AppLocale) => {
    setLocaleState(next);
    persistLocale(next);
  }, []);

  const t = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  const formatDateTime = useCallback(
    (iso: string | undefined, timezone?: string) =>
      formatLocaleDateTime(iso, locale, timezone),
    [locale]
  );

  const formatTime = useCallback(
    (iso: string | Date | undefined, timezone?: string) =>
      formatLocaleTime(iso, locale, timezone),
    [locale]
  );

  const formatNumber = useCallback(
    (value: number) => formatLocaleNumber(value, locale),
    [locale]
  );

  const formatPickupDeadline = useCallback(
    (value: string | undefined, timezone?: string) =>
      formatLocalePickupDeadline(value, locale, timezone, translate(locale, 'common.notSet')),
    [locale]
  );

  const formatStatus = useCallback(
    (status: TicketStatus) => formatTicketStatusLabel(status, locale),
    [locale]
  );

  const formatFilter = useCallback(
    (filter: DashboardQueueFilter) => formatDashboardFilterLabel(filter, locale),
    [locale]
  );

  const pluralRule = useCallback(
    (count: number) => getPluralCategory(count, locale),
    [locale]
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      meta: LOCALE_METADATA[locale],
      setLocale,
      t,
      formatDateTime,
      formatTime,
      formatNumber,
      formatPickupDeadline,
      formatStatus,
      formatFilter,
      pluralRule,
    }),
    [
      locale,
      setLocale,
      t,
      formatDateTime,
      formatTime,
      formatNumber,
      formatPickupDeadline,
      formatStatus,
      formatFilter,
      pluralRule,
    ]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    // Graceful fallback if rendered in an isolated test tree
    return {
      locale: DEFAULT_LOCALE,
      meta: LOCALE_METADATA[DEFAULT_LOCALE],
      setLocale: () => {},
      t: (key, params) => translate(DEFAULT_LOCALE, key, params),
      formatDateTime: (iso, tz) => formatLocaleDateTime(iso, DEFAULT_LOCALE, tz),
      formatTime: (iso, tz) => formatLocaleTime(iso, DEFAULT_LOCALE, tz),
      formatNumber: (v) => formatLocaleNumber(v, DEFAULT_LOCALE),
      formatPickupDeadline: (v, tz) =>
        formatLocalePickupDeadline(v, DEFAULT_LOCALE, tz, 'Not set'),
      formatStatus: (s) => formatTicketStatusLabel(s, DEFAULT_LOCALE),
      formatFilter: (f) => formatDashboardFilterLabel(f, DEFAULT_LOCALE),
      pluralRule: (c) => getPluralCategory(c, DEFAULT_LOCALE),
    };
  }
  return ctx;
}
