"use client";

import { ExternalLink } from 'lucide-react';
import { SITE_CONTENT } from '@/lib/content';
import { useLocale } from '@/components/LocaleProvider';
import { BrandMark } from './BrandMark';
import { SewingScene } from './SewingScene';

export function Footer() {
  const { t } = useLocale();
  const {
    navLabel,
    languages,
    pilot,
    repoHref,
  } = SITE_CONTENT.footer;

  const sectionLinks = [
    { label: t('landing.navHowItWorks'), href: '#how-it-works' },
    { label: t('landing.navAbout'), href: '#about-flowerx' },
  ];

  const localizedTargets = [
    { value: pilot.targets[0].value, label: t('landing.footerTarget1') },
    { value: pilot.targets[1].value, label: t('landing.footerTarget2') },
    { value: pilot.targets[2].value, label: t('landing.footerTarget3') },
  ];

  return (
    <footer className="bg-[var(--fx-charcoal)] text-[var(--fx-cream)]">
      <div className="w-full overflow-hidden pt-8 pb-6 sm:pt-10 sm:pb-8">
        <SewingScene />
      </div>

      <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14">
        {/* Brand + navigation */}
        <div className="grid grid-cols-1 gap-y-12 gap-x-10 border-t border-[var(--fx-charcoal-line)] py-12 sm:py-14 lg:grid-cols-12 lg:gap-x-16 lg:py-16">
          <div className="space-y-5 lg:col-span-5">
            <BrandMark variant="dark" />
            <p className="max-w-md text-[15px] leading-relaxed text-[var(--fx-charcoal-muted)] sm:text-base">
              {t('landing.footerTagline')}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span className="inline-flex items-center rounded-full border border-[var(--fx-charcoal-line)] px-3 py-1.5 text-[11px] font-semibold tracking-[0.06em] uppercase text-[var(--fx-charcoal-muted)]">
                {t('landing.footerCredit')}
              </span>
              <a
                href={repoHref}
                target="_blank"
                rel="noreferrer"
                className="fx-focus-dark group inline-flex items-center gap-1.5 rounded-full border border-[var(--fx-charcoal-line)] px-3 py-1.5 text-[13px] font-medium text-[var(--fx-cream)] transition-colors duration-150 hover:border-[var(--fx-lilac)]/60 hover:text-[var(--fx-lilac)]"
              >
                <span>{t('landing.footerRepoLabel')}</span>
                <ExternalLink
                  className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>

          <nav aria-label={navLabel} className="lg:col-span-7">
            <div className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-3 lg:gap-x-10">
              <div>
                <h2 className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[var(--fx-lilac)]">
                  {t('landing.footerOnThisPage')}
                </h2>
                <ul className="mt-4 space-y-2.5">
                  {sectionLinks.map((link) => (
                    <li key={link.href}>
                      <a
                        href={link.href}
                        className="fx-focus-dark text-[15px] text-[var(--fx-charcoal-muted)] transition-colors duration-150 hover:text-[var(--fx-cream)]"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h2 className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[var(--fx-lilac)]">
                  {t('landing.footerSixLanguages')}
                </h2>
                <ul className="mt-4 space-y-2.5">
                  {languages.map((lang) => (
                    <li
                      key={lang.id}
                      className="flex items-baseline gap-2 text-[15px] text-[var(--fx-charcoal-muted)]"
                    >
                      <span style={{ fontFamily: lang.font }} className="text-[var(--fx-cream)]">
                        {lang.native}
                      </span>
                      <span className="text-[13px]">{lang.label}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h2 className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[var(--fx-lilac)]">
                  {t('landing.footerPilotKicker')}
                </h2>
                <ul className="mt-4 space-y-3.5">
                  {localizedTargets.map((target) => (
                    <li key={target.value} className="flex items-baseline gap-2.5">
                      <span className="shrink-0 font-serif text-[22px] leading-none text-[var(--fx-gold)]">
                        {target.value}
                      </span>
                      <span className="text-[13px] leading-snug text-[var(--fx-charcoal-muted)]">
                        {target.label}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-[12px] leading-relaxed text-[var(--fx-charcoal-muted)]/80">
                  {t('landing.footerPilotScope')}
                </p>
              </div>
            </div>
          </nav>
        </div>
      </div>
    </footer>
  );
}
