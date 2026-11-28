'use client';

import { useEffect, useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import { SITE_CONTENT } from '@/lib/content';
import { BrandMark } from './BrandMark';

const FOOTER_PRODUCT_LINE =
  'Capture tailoring instructions and review them before cutting.';

export function Footer() {
  const { sectionLinks, repoHref } = SITE_CONTENT.footer;
  const footerRef = useRef<HTMLElement | null>(null);
  const stitchRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = footerRef.current;
    const stitchEl = stitchRef.current;
    if (!el || !stitchEl || typeof window === 'undefined') return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const rect = el.getBoundingClientRect();
    const alreadyVisible = rect.top < window.innerHeight && rect.bottom > 0;
    if (alreadyVisible) {
      return;
    }

    stitchEl.dataset.stitch = 'ready';

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          stitchEl.dataset.stitch = 'drawn';
          observer.disconnect();
        }
      },
      { threshold: 0.2 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <footer
      ref={footerRef}
      className="bg-[var(--fx-charcoal)] text-[var(--fx-cream)]"
    >
      <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14">
        {/* Delicate closing divider with a single warm-gold running-stitch seam */}
        <div
          aria-hidden="true"
          className="relative flex h-[3px] w-full items-center overflow-hidden"
        >
          <span className="block h-px w-full bg-[var(--fx-charcoal-line)]" />
          <span
            ref={stitchRef}
            className="fx-footer-stitch absolute inset-y-0 left-0 my-auto h-[2px] w-28 sm:w-36"
          />
        </div>

        {/* Compact single-composition closing strip */}
        <div className="flex flex-col gap-5 py-7 sm:py-8 lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:py-9">
          <div className="flex flex-col gap-1.5 sm:gap-2">
            <BrandMark variant="dark" />
            <p className="max-w-[44ch] text-[14px] leading-relaxed text-[#D2CBC1] sm:text-[15px]">
              {FOOTER_PRODUCT_LINE}
            </p>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-x-6 gap-y-1.5 sm:gap-x-8"
          >
            {sectionLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="fx-focus-dark inline-flex min-h-[40px] items-center whitespace-nowrap text-[14px] font-medium tracking-[0.01em] text-[#DED8CE] underline decoration-transparent underline-offset-[6px] transition-colors duration-150 hover:text-[var(--fx-cream)] hover:decoration-[var(--fx-gold)] sm:text-[15px]"
              >
                {link.label}
              </a>
            ))}

            <a
              href={repoHref}
              target="_blank"
              rel="noreferrer"
              className="fx-focus-dark group inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap text-[14px] font-medium tracking-[0.01em] text-[#DED8CE] underline decoration-transparent underline-offset-[6px] transition-colors duration-150 hover:text-[var(--fx-cream)] hover:decoration-[var(--fx-gold)] sm:text-[15px]"
            >
              <span>GitHub</span>
              <ExternalLink
                className="h-3.5 w-3.5 shrink-0 text-[var(--fx-gold)]/85 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
                strokeWidth={2}
                aria-hidden="true"
              />
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
