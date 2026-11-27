'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { SITE_CONTENT, type CraftPrincipleItem } from '@/lib/content';
import { Reveal } from './MotionWrapper';

const EASE_SETTLE = [0.16, 1, 0.3, 1] as const;

export function AboutFlowerX() {
  const {
    id,
    kicker,
    kickerMeta,
    headingLead,
    headingAccent,
    paragraphs,
    ctaLabel,
    ctaHref,
    folioLabel,
    principles,
  } = SITE_CONTENT.about;

  const [activeId, setActiveId] = useState<CraftPrincipleItem['id']>(principles[0].id);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prefersReduced = useReducedMotion();

  const activeIndex = Math.max(
    0,
    principles.findIndex((item) => item.id === activeId)
  );
  const activePrinciple = principles[activeIndex] ?? principles[0];

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % principles.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + principles.length) % principles.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = principles.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const target = principles[nextIndex];
      if (target) {
        setActiveId(target.id);
        tabRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <section
        id={id}
        aria-labelledby="about-flowerx-heading"
        className="scroll-mt-16 border-t border-[var(--fx-ink-line)] py-20 sm:py-28 lg:py-32"
      >
        <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14">
          <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-12 lg:gap-14 xl:gap-20">
            {/* Left column (5 cols): Editorial manifesto + single workspace CTA */}
            <Reveal className="lg:col-span-5">
              <div className="space-y-6">
                {/* Quiet unboxed metadata line */}
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] sm:text-sm font-semibold tracking-[0.02em] text-[var(--fx-ink-muted)]">
                  <span>{kicker}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--fx-ink)]">{kickerMeta}</span>
                </p>

                <h2
                  id="about-flowerx-heading"
                  className="text-[clamp(2.15rem,3.6vw,3.35rem)] font-extrabold leading-[1.06] tracking-[-0.03em] text-[var(--fx-ink)] text-balance"
                >
                  <span className="block">{headingLead}</span>
                  <span className="font-serif italic font-normal tracking-[-0.01em] text-[1.08em]">
                    {headingAccent}
                  </span>
                </h2>

                <div className="max-w-[52ch] space-y-4 pt-1">
                  {paragraphs.map((paragraph, index) => (
                    <p
                      key={index}
                      className="text-[16px] sm:text-[17px] leading-[1.72] text-[var(--fx-ink-muted)]"
                    >
                      {paragraph}
                    </p>
                  ))}
                </div>

                {/* Hairline separation + single focused workspace CTA */}
                <div className="pt-5 border-t border-[var(--fx-ink-line)]">
                  <Link
                    href={ctaHref}
                    className="fx-focus group inline-flex min-h-[44px] items-center justify-center gap-2.5 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-6 py-3 text-[15px] font-semibold text-[var(--fx-cream)] whitespace-nowrap shrink-0 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#2A2724] hover:shadow-[3px_3px_0_0_var(--fx-gold)] active:translate-y-0"
                  >
                    <span>{ctaLabel}</span>
                    <ArrowRight
                      className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              </div>
            </Reveal>

            {/* Right column (7 cols): Interactive Craft Principles Folio */}
            <Reveal delay={0.08} className="lg:col-span-7">
              <div className="overflow-hidden rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow-sm">
                {/* Folio header + interactive principle tabs */}
                <div className="border-b border-[var(--fx-ink-line)] px-5 pt-5 sm:px-8 sm:pt-6">
                  <div className="flex items-center justify-between gap-4 pb-4">
                    <p className="text-[13px] font-semibold tracking-[0.02em] text-[var(--fx-ink-muted)]">
                      {folioLabel}
                    </p>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[var(--fx-ink-muted)]">
                      {activePrinciple.number} / 0{principles.length}
                    </span>
                  </div>

                  <div
                    role="tablist"
                    aria-label={folioLabel}
                    className="-mb-px flex items-center gap-2 overflow-x-auto sm:gap-6 [scrollbar-width:none]"
                  >
                    {principles.map((item, index) => {
                      const isSelected = item.id === activePrinciple.id;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            tabRefs.current[index] = el;
                          }}
                          id={`flowerx-tab-${item.id}`}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          aria-controls={`flowerx-panel-${item.id}`}
                          tabIndex={isSelected ? 0 : -1}
                          onClick={() => setActiveId(item.id)}
                          onKeyDown={(event) => handleTabKeyDown(event, index)}
                          className={`fx-focus relative inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 px-1.5 pb-3.5 pt-1 text-[14px] sm:text-[15px] font-semibold transition-colors duration-150 ${
                            isSelected
                              ? 'text-[var(--fx-ink)]'
                              : 'text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)]'
                          }`}
                        >
                          <span className="font-mono text-xs tabular-nums opacity-70">
                            {item.number}
                          </span>
                          <span>{item.tabLabel}</span>

                          {isSelected && (
                            <motion.span
                              layoutId="flowerx-principle-indicator"
                              transition={
                                prefersReduced
                                  ? { duration: 0 }
                                  : { duration: 0.18, ease: EASE_SETTLE }
                              }
                              aria-hidden="true"
                              className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-[2px] bg-[var(--fx-gold)] shadow-[0_-1px_0_0_var(--fx-ink)_inset]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Animated principle reading panel */}
                <div className="px-5 py-7 sm:px-8 sm:py-9 lg:px-10 lg:py-10">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={activePrinciple.id}
                      id={`flowerx-panel-${activePrinciple.id}`}
                      role="tabpanel"
                      aria-labelledby={`flowerx-tab-${activePrinciple.id}`}
                      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                      transition={{ duration: 0.18, ease: EASE_SETTLE }}
                      className="space-y-6"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:gap-5">
                        <span
                          aria-hidden="true"
                          className="font-serif italic text-[52px] sm:text-[64px] leading-none tabular-nums text-[var(--fx-gold)] [-webkit-text-stroke:1.25px_var(--fx-ink)] shrink-0"
                        >
                          {activePrinciple.number}
                        </span>
                        <h3 className="text-[22px] sm:text-[26px] xl:text-[28px] font-extrabold tracking-[-0.025em] leading-[1.18] text-[var(--fx-ink)] text-balance">
                          {activePrinciple.title}
                        </h3>
                      </div>

                      <p className="max-w-[58ch] text-[15px] sm:text-[16px] leading-[1.72] text-[var(--fx-ink)]/88">
                        {activePrinciple.description}
                      </p>

                      {/* Unboxed hairline practice detail (no nested cards or thick left bars) */}
                      <div className="pt-5 border-t border-[var(--fx-ink-line)] flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
                        <span className="text-[13px] font-bold text-[var(--fx-ink)] whitespace-nowrap shrink-0">
                          {activePrinciple.practiceLabel}
                        </span>
                        <span
                          aria-hidden="true"
                          className="hidden sm:inline text-[var(--fx-ink-muted)]"
                        >
                          ·
                        </span>
                        <p className="text-[14px] leading-relaxed text-[var(--fx-ink-muted)]">
                          {activePrinciple.practiceDetail}
                        </p>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}
