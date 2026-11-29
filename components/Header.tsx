"use client";

const beforeTheCutLogo = '/before-the-cut-logo.png';
import Link from 'next/link';
import { SITE_CONTENT } from '@/lib/content';
import { useLocale } from '@/components/LocaleProvider';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

export function Header() {
  const { t } = useLocale();

  const navLinks = [
    { label: t('landing.navHowItWorks'), href: '#how-it-works' },
    { label: t('landing.navAbout'), href: '#about-flowerx' },
  ];

  return (
    <header className="w-full border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]">
      <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-2.5 sm:gap-4 px-4 sm:px-8 lg:px-12 xl:px-14 min-h-[72px] sm:min-h-20 xl:min-h-[88px] py-2">
        <a
          href={SITE_CONTENT.brand.homeHref}
          aria-label="Before the Cut"
          className="fx-focus inline-flex items-center shrink-0 py-1 transition-opacity duration-150 hover:opacity-85"
        >
          <img
            src={beforeTheCutLogo}
            alt="Before the Cut"
            referrerPolicy="no-referrer"
            className="h-11 sm:h-16 md:h-[68px] xl:h-[76px] w-auto object-contain"
          />
        </a>

        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-6 xl:gap-10 shrink-0"
        >
          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="fx-focus relative py-2.5 text-[13px] sm:text-sm xl:text-[15px] font-medium text-[var(--fx-ink)] whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[var(--fx-ink-muted)] after:absolute after:left-0 after:right-0 after:bottom-1.5 after:h-[1.5px] after:bg-[var(--fx-ink)] after:origin-left after:scale-x-0 after:transition-transform after:duration-200 hover:after:scale-x-100"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <LanguageSwitcher />

          <Link
            href="/sign-in"
            className="fx-focus hidden sm:inline-flex items-center justify-center rounded-[7px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3.5 py-2 text-[13px] sm:text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap shrink-0 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[var(--fx-lilac)] fx-editorial-shadow-xs active:translate-y-0"
          >
            {t('common.openWorkspace')}
          </Link>
        </div>
      </div>
    </header>
  );
}
