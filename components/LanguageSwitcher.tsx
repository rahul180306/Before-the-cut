"use client";

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { useLocale } from '@/components/LocaleProvider';
import { LOCALE_METADATA, SUPPORTED_LOCALES, type AppLocale } from '@/lib/i18n';

export function LanguageSwitcher({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { locale, setLocale, t } = useLocale();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    Math.max(0, SUPPORTED_LOCALES.indexOf(locale))
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  const currentMeta = LOCALE_METADATA[locale];
  const currentIndex = Math.max(0, SUPPORTED_LOCALES.indexOf(locale));

  const openMenuAt = (index: number) => {
    setActiveIndex(index);
    setOpen(true);
    window.requestAnimationFrame(() => {
      optionRefs.current[index]?.focus();
    });
  };

  // Close on outside pointer click
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [open]);

  const selectAndClose = (nextLocale: AppLocale) => {
    setLocale(nextLocale);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const focusOptionAt = (index: number) => {
    const count = SUPPORTED_LOCALES.length;
    const wrapped = (index + count) % count;
    setActiveIndex(wrapped);
    optionRefs.current[wrapped]?.focus();
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const targetIndex =
        event.key === 'ArrowDown'
          ? (currentIndex + 1) % SUPPORTED_LOCALES.length
          : (currentIndex - 1 + SUPPORTED_LOCALES.length) % SUPPORTED_LOCALES.length;
      openMenuAt(targetIndex);
    } else if (event.key === 'Home') {
      event.preventDefault();
      openMenuAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      openMenuAt(SUPPORTED_LOCALES.length - 1);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    }
  };

  const handleOptionKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
    code: AppLocale
  ) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusOptionAt(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusOptionAt(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusOptionAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusOptionAt(SUPPORTED_LOCALES.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        selectAndClose(code);
        break;
      case 'Escape':
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case 'Tab':
        setOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div ref={containerRef} className="relative inline-block shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={`${t('lang.switcherLabel')}: ${currentMeta.nativeName}`}
        title={t('lang.currentNote')}
        lang={currentMeta.htmlLang}
        style={{ fontFamily: currentMeta.fontFamily }}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openMenuAt(currentIndex);
          }
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`fx-focus inline-flex shrink-0 items-center justify-between gap-1.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] text-[var(--fx-ink)] hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/30 transition-colors duration-150 ${
          compact
            ? 'min-h-[38px] px-2.5 py-1.5 text-xs sm:text-[13px]'
            : 'min-h-[40px] px-3 py-1.5 text-[13px]'
        } font-bold leading-[1.45]`}
      >
        <Languages className="h-3.5 w-3.5 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
        <span className="max-w-[92px] sm:max-w-[120px] truncate py-0.5 leading-[1.45]">
          {currentMeta.nativeName}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--fx-ink-muted)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={t('lang.switcherLabel')}
          className="absolute right-0 z-50 mt-2 w-[220px] max-w-[calc(100vw-1.5rem)] rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-1.5 fx-editorial-shadow-sm"
        >
          <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold leading-[1.4] text-[var(--fx-ink-muted)] border-b border-[var(--fx-ink-line)] mb-1">
            {t('lang.switcherLabel')}
          </p>
          <div className="max-h-[min(320px,60vh)] overflow-y-auto space-y-0.5 py-0.5">
            {SUPPORTED_LOCALES.map((code: AppLocale, idx: number) => {
              const meta = LOCALE_METADATA[code];
              const isSelected = locale === code;
              const isFocused = activeIndex === idx;
              return (
                <button
                  key={code}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-label={t('lang.switchToLanguage', { language: meta.nativeName })}
                  lang={meta.htmlLang}
                  style={{ fontFamily: meta.fontFamily }}
                  tabIndex={isFocused ? 0 : -1}
                  onClick={() => selectAndClose(code)}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onKeyDown={(e) => handleOptionKeyDown(e, idx, code)}
                  className={`fx-focus flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-[13.5px] leading-[1.5] transition-colors ${
                    isSelected
                      ? 'bg-[var(--fx-ink)] font-bold text-[var(--fx-cream)]'
                      : 'font-semibold text-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/55'
                  }`}
                >
                  <span className="truncate py-0.5">{meta.nativeName}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {code !== 'en-IN' && (
                      <span
                        className={`text-[11px] font-medium leading-none ${
                          isSelected ? 'text-[var(--fx-cream)]/75' : 'text-[var(--fx-ink-muted)]'
                        }`}
                      >
                        {meta.englishName}
                      </span>
                    )}
                    {isSelected ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fx-gold)]" aria-hidden="true" />
                    ) : (
                      <span className="inline-block h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-1 border-t border-[var(--fx-ink-line)] px-2.5 pt-1.5 pb-1 text-[10.5px] leading-[1.45] text-[var(--fx-ink-muted)]">
            {t('lang.currentNote')}
          </p>
        </div>
      )}
    </div>
  );
}
