import { ArrowDown } from 'lucide-react';
import { AboutFlowerX } from '@/components/AboutFlowerX';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { HowItWorks } from '@/components/HowItWorks';
import { MotionProvider, Reveal } from '@/components/MotionWrapper';
import { VoiceIllustration } from '@/components/VoiceIllustration';
import { SITE_CONTENT } from '@/lib/content';

export default function HomePage() {
  const { skipLink, hero } = SITE_CONTENT;

  return (
    <MotionProvider>
      <div id="top" className="min-h-screen flex flex-col bg-[var(--fx-cream)] text-[var(--fx-ink)]">
        {/* Accessible keyboard skip link */}
        <a
          href={skipLink.href}
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[6px] focus:border-[1.5px] focus:border-[var(--fx-ink)] focus:bg-[var(--fx-gold)] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-[var(--fx-ink)]"
        >
          {skipLink.label}
        </a>

        <Header />

        <main id="main-content" className="flex-1">
          {/* Hero Section — 2 columns on desktop, stacked headline-first on mobile */}
          <section
            aria-labelledby="hero-headline"
            className="mx-auto max-w-[1160px] px-4 sm:px-8 lg:px-10 pt-12 pb-20 sm:pt-16 sm:pb-24 lg:pt-20 lg:pb-28"
          >
            <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-12">
              {/* Left column: Headline, supporting copy, primary CTA */}
              <div className="lg:col-span-6 space-y-6 sm:space-y-7">
                <h1
                  id="hero-headline"
                  className="text-[clamp(2.55rem,5.2vw,4.35rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-[var(--fx-ink)] text-balance"
                >
                  <span>{hero.headlineLead}</span>
                  <br className="hidden lg:block" />{' '}
                  <span className="font-serif italic font-normal tracking-[-0.01em] text-[1.08em]">
                    {hero.headlineAccent}
                  </span>
                </h1>

                <p className="max-w-[46ch] text-[16px] sm:text-[18px] leading-[1.68] text-[var(--fx-ink-muted)]">
                  {hero.supportingCopy}
                </p>

                <div className="pt-1">
                  <a
                    href={hero.ctaHref}
                    className="fx-focus group inline-flex items-center justify-center gap-2.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-6 py-3.5 text-[15px] font-semibold text-[var(--fx-cream)] whitespace-nowrap shrink-0 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
                  >
                    <span>{hero.ctaLabel}</span>
                    <ArrowDown
                      className="h-4 w-4 transition-transform duration-150 group-hover:translate-y-0.5"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  </a>
                </div>
              </div>

              {/* Right column: Read-only HTML/CSS VoiceIllustration */}
              <div className="lg:col-span-6">
                <Reveal immediate delay={0.08}>
                  <VoiceIllustration />
                </Reveal>
              </div>
            </div>
          </section>

          <HowItWorks />
          <AboutFlowerX />
        </main>

        <Footer />
      </div>
    </MotionProvider>
  );
}
