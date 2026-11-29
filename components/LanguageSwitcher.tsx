"use client";

import React, { useRef } from 'react';
import { Languages } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import { LOCALE_METADATA, SUPPORTED_LOCALES, type AppLocale } from '@/lib/i18n';

export function LanguageSwitcher({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { locale, setLocale, t } = useLocale();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = SUPPORTED_LOCALES.length;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % count;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetLocale = SUPPORTED_LOCALES[nextIndex];
      if (targetLocale) {
        setLocale(targetLocale);
        buttonRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('lang.switcherLabel')}
      title={t('lang.currentNote')}
      className="inline-flex shrink-0 items-center rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] p-0.5"
    >
      {!compact && (
        <span
          aria-hidden="true"
          className="hidden sm:inline-flex items-center pl-2 pr-1 text-[var(--fx-ink-muted)]"
        >
          <Languages className="h-3.5 w-3.5" />
        </span>
      )}
      {SUPPORTED_LOCALES.map((code: AppLocale, idx: number) => {
        const active = locale === code;
        const meta = LOCALE_METADATA[code];
        const ariaLabel =
          code === 'ta-IN' ? t('lang.switchToTa') : t('lang.switchToEn');
        return (
          <button
            key={code}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={ariaLabel}
            tabIndex={active ? 0 : -1}
            lang={meta.htmlLang}
            onClick={() => setLocale(code)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`fx-focus inline-flex min-h-[36px] sm:min-h-[38px] items-center justify-center rounded-[6px] px-2.5 sm:px-3 text-xs sm:text-[13px] font-bold whitespace-nowrap transition-colors duration-150 ${
              active
                ? 'bg-[var(--fx-ink)] text-[var(--fx-cream)]'
                : 'text-[var(--fx-ink-muted)] hover:bg-[var(--fx-lilac)]/40 hover:text-[var(--fx-ink)]'
            }`}
          >
            {meta.shortLabel}
          </button>
        );
      })}
    </div>
  );
}
