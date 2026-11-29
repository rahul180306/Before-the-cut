"use client";

import { useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { ArrowRight, ArrowUpRight, Laptop, Smartphone } from 'lucide-react';
import { SITE_CONTENT } from '@/lib/content';
import { useLocale } from '@/components/LocaleProvider';

interface PillarItem {
  number: string;
  title: string;
  body: string;
  detail: string;
  isRoadmap?: boolean;
}

const EASE_SETTLE = [0.16, 1, 0.3, 1] as const;

function splitNarrativeBeats(
  paragraphs: readonly string[],
  plannedNoteLabel: string,
  plannedNoteValue: string,
): { coreQuestion: string; pillars: PillarItem[] } {
  const firstParagraph = paragraphs[0] ?? '';
  const secondParagraph = paragraphs[1] ?? '';

  const questionMatch = firstParagraph.match(/(What happens[^?]+\?)/);
  const coreQuestion =
    questionMatch?.[1] ??
    'What happens when AI mishears the one detail that matters?';

  const splitMarker = ' Our next step';
  const splitIdx = secondParagraph.indexOf(splitMarker);
  const reviewCopy =
    splitIdx !== -1 ? secondParagraph.slice(0, splitIdx).trim() : secondParagraph;
  const roadmapCopy =
    splitIdx !== -1
      ? secondParagraph.slice(splitIdx).trim()
      : `${plannedNoteLabel}: ${plannedNoteValue}.`;

  const pillars: PillarItem[] = [
    {
      number: '01',
      title: 'The origin question',
      body: firstParagraph,
      detail: 'India Runs on Voice hackathon',
    },
    {
      number: '02',
      title: 'Review before committing',
      body: reviewCopy,
      detail: 'Clear review · Fast correction',
    },
    {
      number: '03',
      title: 'Continuity across devices',
      body: roadmapCopy,
      detail: `${plannedNoteLabel} · ${plannedNoteValue}`,
      isRoadmap: true,
    },
  ];

  return { coreQuestion, pillars };
}

interface PillarCardProps {
  pillar: PillarItem;
  index: number;
  isActive: boolean;
  onSelect: () => void;
  progress: MotionValue<number>;
  reducedMotion: boolean;
}

function PillarCard({
  pillar,
  index,
  isActive,
  onSelect,
  progress,
  reducedMotion,
}: PillarCardProps) {
  const start = index * 0.14;
  const end = Math.min(0.82, start + 0.44);
  const y = useTransform(progress, [start, end], [16 + index * 6, 0]);
  const opacity = useTransform(progress, [start, end], [0.72, 1]);

  return (
    <motion.div
      style={reducedMotion ? undefined : { y, opacity }}
      className="relative"
    >
      <button
        type="button"
        aria-pressed={isActive}
        onClick={onSelect}
        onMouseEnter={onSelect}
        onFocus={onSelect}
        className="fx-focus group relative block w-full min-h-[44px] rounded-[14px] text-left transition-transform duration-200 ease-out hover:-translate-y-0.5 active:translate-y-0"
      >
        {/* Resting hairline frame */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-[14px] border transition-colors duration-200 ${
            isActive
              ? 'border-transparent'
              : 'border-[var(--fx-ink-line)] bg-[var(--fx-cream-card)]/45 group-hover:border-[var(--fx-ink)]/40 group-hover:bg-[var(--fx-cream-card)]/80'
          }`}
        />

        {/* Shared active surface highlight */}
        {isActive && (
          <motion.span
            layoutId="flowerx-active-pillar-surface"
            aria-hidden="true"
            transition={
              reducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 420, damping: 34 }
            }
            className="pointer-events-none absolute inset-0 rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] shadow-[4px_4px_0_0_var(--fx-ink)]"
          />
        )}

        <div className="relative z-10 p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-baseline gap-4 min-w-0">
              <span
                className={`font-mono text-xs sm:text-[13px] font-bold tracking-[0.06em] tabular-nums transition-colors duration-150 ${
                  isActive
                    ? 'text-[var(--fx-ink)]'
                    : 'text-[var(--fx-ink-muted)] group-hover:text-[var(--fx-ink)]'
                }`}
              >
                {pillar.number}
              </span>
              <h3 className="text-[19px] sm:text-[22px] font-extrabold tracking-[-0.02em] leading-[1.2] text-[var(--fx-ink)]">
                {pillar.title}
              </h3>
            </div>

            <ArrowUpRight
              aria-hidden="true"
              strokeWidth={2}
              className={`h-4 w-4 shrink-0 mt-1 transition-all duration-200 ease-out ${
                isActive
                  ? 'translate-x-0.5 -translate-y-0.5 text-[var(--fx-ink)] opacity-100'
                  : 'text-[var(--fx-ink-muted)] opacity-55 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--fx-ink)] group-hover:opacity-100'
              }`}
            />
          </div>

          <p
            className={`mt-3.5 pl-0 sm:pl-9 max-w-[62ch] text-[15.5px] sm:text-[17px] leading-[1.72] transition-colors duration-150 ${
              isActive
                ? 'text-[var(--fx-ink)]'
                : 'text-[var(--fx-ink-muted)] group-hover:text-[var(--fx-ink)]/90'
            }`}
          >
            {pillar.body}
          </p>

          <div className="mt-5 pt-4 sm:ml-9 border-t border-[var(--fx-ink-line)] flex items-center justify-between gap-4">
            <span className="text-[12.5px] sm:text-[13px] font-semibold text-[var(--fx-ink-muted)]">
              {pillar.detail}
            </span>

            {pillar.isRoadmap ? (
              <span
                aria-hidden="true"
                className={`inline-flex items-center gap-1.5 shrink-0 transition-colors duration-200 ${
                  isActive ? 'text-[var(--fx-ink)]' : 'text-[var(--fx-ink-muted)]'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" strokeWidth={2} />
                <ArrowRight
                  className={`h-3 w-3 transition-transform duration-200 ${
                    isActive ? 'translate-x-0.5 text-[var(--fx-ink)]' : ''
                  }`}
                  strokeWidth={2.2}
                />
                <Laptop className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="relative h-[2px] w-10 overflow-hidden bg-[var(--fx-ink)]/12 shrink-0"
              >
                <motion.span
                  initial={false}
                  animate={{ scaleX: isActive ? 1 : 0.25 }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.2,
                    ease: EASE_SETTLE,
                  }}
                  className="block h-full w-full origin-left bg-[var(--fx-gold)]"
                />
              </span>
            )}
          </div>
        </div>
      </button>
    </motion.div>
  );
}

export function AboutFlowerX() {
  const { id } = SITE_CONTENT.about;
  const { t } = useLocale();

  const sectionRef = useRef<HTMLElement>(null);
  const reducedMotion = Boolean(useReducedMotion());
  const [activeIndex, setActiveIndex] = useState(0);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start 82%', 'end 68%'],
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 140,
    damping: 28,
    restDelta: 0.001,
  });
  const railScaleX = useTransform(smoothProgress, [0, 1], [0.14, 1]);

  const kicker = t('landing.aboutKicker');
  const headingLead = t('landing.aboutHeadingLead');
  const headingAccent = t('landing.aboutHeadingAccent');
  const plannedNoteLabel = t('landing.aboutPlannedLabel');
  const plannedNoteValue = t('landing.aboutPlannedValue');
  const coreQuestion = t('landing.aboutQuote');
  const pillars: PillarItem[] = [
    {
      number: '01',
      title: t('landing.aboutPillar1Title'),
      body: t('landing.aboutPillar1Body'),
      detail: t('landing.aboutPillar1Detail'),
    },
    {
      number: '02',
      title: t('landing.aboutPillar2Title'),
      body: t('landing.aboutPillar2Body'),
      detail: t('landing.aboutPillar2Detail'),
    },
    {
      number: '03',
      title: t('landing.aboutPillar3Title'),
      body: t('landing.aboutPillar3Body'),
      detail: `${plannedNoteLabel} · ${plannedNoteValue}`,
      isRoadmap: true,
    },
  ];
  void splitNarrativeBeats;
  const activePillar = pillars[activeIndex] ?? pillars[0];

  return (
    <section
      ref={sectionRef}
      id={id}
      aria-labelledby="about-flowerx-heading"
      className="scroll-mt-16 border-t border-[var(--fx-ink-line)] py-20 sm:py-28 lg:py-32"
    >
      <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-14 xl:gap-20 items-start">
          {/* Left sticky editorial anchor */}
          <div className="lg:col-span-5 lg:sticky lg:top-28 space-y-7">
            <div className="space-y-4">
              {/* Quiet unboxed metadata line */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] sm:text-[14px] font-semibold tracking-[0.02em] text-[var(--fx-ink-muted)]">
                <span>{kicker}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[12px] tabular-nums text-[var(--fx-ink)]">
                  {activePillar.number} / 03
                </span>
              </div>

              <h2
                id="about-flowerx-heading"
                className="text-[36px] sm:text-[46px] xl:text-[54px] font-extrabold tracking-[-0.03em] leading-[1.04] text-[var(--fx-ink)] text-balance"
              >
                {headingLead ? <span>{headingLead} </span> : null}
                <span className="font-serif italic font-normal tracking-[-0.01em] text-[1.08em]">
                  {headingAccent}
                </span>
              </h2>

              {/* Scroll-linked architectural progress rule */}
              <div
                aria-hidden="true"
                className="relative h-[2px] w-full max-w-[260px] bg-[var(--fx-ink)]/14 overflow-hidden"
              >
                <motion.div
                  style={{ scaleX: reducedMotion ? 1 : railScaleX }}
                  className="h-full w-full origin-left bg-[var(--fx-ink)]"
                />
                <motion.div
                  style={{ scaleX: reducedMotion ? 0.35 : railScaleX }}
                  className="absolute inset-y-0 left-0 w-10 origin-left bg-[var(--fx-gold)]"
                />
              </div>
            </div>

            {/* Featured core question pull-quote */}
            <div className="pt-6 border-t border-[var(--fx-ink-line)] space-y-4">
              <blockquote className="font-serif italic text-[24px] sm:text-[28px] xl:text-[31px] leading-[1.28] tracking-[-0.01em] text-[var(--fx-ink)] text-balance">
                &ldquo;{coreQuestion}&rdquo;
              </blockquote>

              <div className="min-h-[22px] flex items-center gap-2 text-[13px] font-semibold text-[var(--fx-ink-muted)]">
                <span className="font-mono text-[12px] tabular-nums text-[var(--fx-ink)]">
                  {activePillar.number}
                </span>
                <span aria-hidden="true">·</span>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={activePillar.number}
                    initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.16,
                      ease: EASE_SETTLE,
                    }}
                    className="text-[var(--fx-ink)]"
                  >
                    {activePillar.title}
                  </motion.span>
                </AnimatePresence>
              </div>
            </div>

            {/* Unboxed cross-device roadmap strip */}
            <div className="pt-5 border-t border-[var(--fx-ink-line)] flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] sm:text-[14px]">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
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

              <span
                aria-hidden="true"
                className={`inline-flex items-center gap-1.5 transition-colors duration-200 ${
                  activeIndex === 2
                    ? 'text-[var(--fx-ink)]'
                    : 'text-[var(--fx-ink-muted)]'
                }`}
              >
                <Smartphone className="h-4 w-4" strokeWidth={1.85} />
                <ArrowRight
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    activeIndex === 2 ? 'translate-x-0.5' : ''
                  }`}
                  strokeWidth={2}
                />
                <Laptop className="h-4 w-4" strokeWidth={1.85} />
              </span>
            </div>
          </div>

          {/* Right interactive pillar stack */}
          <div className="lg:col-span-7 space-y-4 sm:space-y-5">
            {pillars.map((pillar, index) => (
              <PillarCard
                key={pillar.number}
                pillar={pillar}
                index={index}
                isActive={activeIndex === index}
                onSelect={() => setActiveIndex(index)}
                progress={smoothProgress}
                reducedMotion={reducedMotion}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
