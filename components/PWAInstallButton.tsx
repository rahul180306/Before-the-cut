"use client";

import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '@/lib/use-pwa-install';
import { useLocale } from '@/components/LocaleProvider';

export function PWAInstallButton({
  variant = 'menu',
  onActionComplete,
}: {
  variant?: 'menu' | 'inline';
  onActionComplete?: () => void;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useLocale();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    await install();
    onActionComplete?.();
  };

  if (isInstallable) {
    return (
      <button
        role={variant === 'menu' ? 'menuitem' : undefined}
        type="button"
        onClick={() => void handleInstallClick()}
        className={
          variant === 'menu'
            ? 'fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-semibold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-cream)]'
            : 'fx-focus inline-flex min-h-[40px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3.5 py-2 text-xs font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]/40'
        }
      >
        <Download className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
        <span>{t('pwa.installApp')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          role={variant === 'menu' ? 'menuitem' : undefined}
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'menu'
              ? 'fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-semibold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-cream)]'
              : 'fx-focus inline-flex min-h-[40px] items-center gap-2 rounded-[8px] border border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3.5 py-2 text-xs font-semibold text-[var(--fx-ink)] hover:bg-[var(--fx-cream)]'
          }
        >
          <Share className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
          <span>{t('pwa.installIos')}</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-pwa-guide-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          >
            <div className="w-full max-w-sm rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 fx-editorial-shadow">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--fx-ink-line)] pb-3">
                <h3
                  id="ios-pwa-guide-title"
                  className="text-base font-extrabold text-[var(--fx-ink)]"
                >
                  {t('pwa.iosTitle')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label={t('common.close')}
                  className="fx-focus inline-flex h-10 w-10 items-center justify-center rounded-[8px] hover:bg-[var(--fx-cream)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-4 space-y-2 text-sm leading-relaxed text-[var(--fx-ink-muted)]">
                <p>{t('pwa.iosStep1')}</p>
                <p>{t('pwa.iosStep2')}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowIOSGuide(false);
                  onActionComplete?.();
                }}
                className="fx-focus mt-5 min-h-[44px] w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-sm font-bold text-[var(--fx-cream)]"
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
