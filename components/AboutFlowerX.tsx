"use client";

import { SITE_CONTENT } from '@/lib/content';
import { Reveal } from './MotionWrapper';

export function AboutFlowerX() {
  const { id, kicker, heading, paragraphs, plannedNoteLabel, plannedNoteValue } =
    SITE_CONTENT.about;

  return (
    <section
      id={id}
      aria-labelledby="about-flowerx-heading"
      className="scroll-mt-16 border-t border-[var(--fx-ink-line)] py-20 sm:py-24 lg:py-28"
    >
      <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14">
        <Reveal>
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12 xl:gap-16 items-start">
            {/* Compact editorial left anchor */}
            <div className="lg:col-span-4 space-y-3">
              <p className="text-xs sm:text-[13px] font-semibold tracking-[0.04em] text-[var(--fx-ink-muted)]">
                {kicker}
              </p>
              <h2
                id="about-flowerx-heading"
                className="text-[28px] sm:text-[34px] xl:text-[38px] font-extrabold tracking-[-0.025em] leading-[1.15] text-[var(--fx-ink)]"
              >
                {heading}
              </h2>
              <div
                aria-hidden="true"
                className="flex items-center gap-2 pt-1"
              >
                <span className="h-[3px] w-10 bg-[var(--fx-ink)]" />
                <span className="h-[3px] w-4 bg-[var(--fx-gold)]" />
              </div>
            </div>

            {/* Editorial narrative */}
            <div className="lg:col-span-8 max-w-[68ch] space-y-5">
              {paragraphs.map((paragraph, index) => (
                <p
                  key={index}
                  className="text-[16px] sm:text-[17px] xl:text-[18px] leading-[1.75] text-[var(--fx-ink)]/90"
                >
                  {paragraph}
                </p>
              ))}

              {/* Unboxed quiet editorial roadmap note */}
              <div className="pt-4 border-t border-[var(--fx-ink-line)] flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[13px] sm:text-[14px]">
                <span className="font-semibold text-[var(--fx-ink)]">
                  {plannedNoteLabel}
                </span>
                <span aria-hidden="true" className="text-[var(--fx-ink-muted)]">
                  ·
                </span>
                <span className="text-[var(--fx-ink-muted)]">
                  {plannedNoteValue}
                </span>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
