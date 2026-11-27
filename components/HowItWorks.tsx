import { Check, Pencil, Volume2 } from 'lucide-react';
import { SITE_CONTENT, type StepItem } from '@/lib/content';
import { Reveal } from './MotionWrapper';

function SpeakVignette() {
  const { bubbleLabel, signTitle, signSubtitle } =
    SITE_CONTENT.howItWorks.vignettes.speak;

  return (
    <div
      aria-hidden="true"
      className="relative flex h-[176px] w-full flex-col items-center justify-end pb-2 select-none"
    >
      {/* Lilac announcement speech bubble inspired by editorial transit signage */}
      <div className="relative z-10 mb-2.5 flex items-center gap-2 rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] px-3.5 py-2 fx-editorial-shadow-xs">
        <Volume2 className="h-3.5 w-3.5 shrink-0 text-[var(--fx-ink)]" strokeWidth={2.2} />
        <span className="text-[12px] font-semibold tracking-[-0.01em] text-[var(--fx-ink)] whitespace-nowrap">
          {bubbleLabel}
        </span>
        {/* Pure CSS speech pointer */}
        <span className="absolute -bottom-[6px] left-6 h-2.5 w-2.5 rotate-45 border-b-[1.5px] border-r-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)]" />
      </div>

      {/* Golden Indian-editorial signage plaque with double inner border */}
      <div className="relative z-10 w-[86%] max-w-[236px] xl:max-w-[280px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] p-1 fx-editorial-shadow-xs">
        <div className="rounded-[5px] border border-[var(--fx-ink)] px-3 py-2 text-center">
          <p className="text-[14px] font-extrabold tracking-[0.06em] text-[var(--fx-ink)] leading-tight">
            {signTitle}
          </p>
          <div className="my-1 h-px w-full bg-[var(--fx-ink)]/70" />
          <p className="text-[10px] font-semibold tracking-[0.08em] text-[var(--fx-ink)]/90">
            {signSubtitle}
          </p>
        </div>
      </div>

      {/* Dual ink-striped station posts & platform base */}
      <div className="flex w-[60%] max-w-[164px] xl:max-w-[196px] justify-between px-4">
        <span
          className="h-5 w-1.5 border-x border-[var(--fx-ink)]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(to bottom, #1E1C1A 0 4px, #FBF8E9 4px 8px)',
          }}
        />
        <span
          className="h-5 w-1.5 border-x border-[var(--fx-ink)]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(to bottom, #1E1C1A 0 4px, #FBF8E9 4px 8px)',
          }}
        />
      </div>
      <div className="h-2 w-[90%] max-w-[248px] xl:max-w-[296px] rounded-[3px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)]" />
    </div>
  );
}

function ReviewVignette() {
  const { headerLeft, headerRight, prefix, misheard, corrected, note } =
    SITE_CONTENT.howItWorks.vignettes.review;

  return (
    <div className="flex h-[176px] w-full items-center justify-center">
      {/* Memorable single-detail AI mishearing correction slip */}
      <div className="w-full max-w-[288px] xl:max-w-[332px] rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] px-3.5 py-2">
          <span className="text-[11px] font-semibold text-[var(--fx-ink)]">
            {headerLeft}
          </span>
          <span className="text-[11px] font-semibold text-[var(--fx-ink)]/80">
            {headerRight}
          </span>
        </div>

        <div className="px-3.5 py-3.5 space-y-2.5">
          <p className="text-[13px] leading-[1.6] text-[var(--fx-ink)]">
            <span className="text-[var(--fx-ink-muted)]">{prefix} </span>
            <del className="decoration-[1.5px] decoration-[var(--fx-ink)] text-[var(--fx-ink-muted)] mr-1.5">
              {misheard}
            </del>
            <ins className="no-underline inline-flex items-center gap-1 rounded-[5px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] px-2 py-0.5 text-[13px] font-bold text-[var(--fx-ink)] fx-editorial-shadow-xs align-baseline">
              <span>{corrected}</span>
              <Pencil className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden="true" />
            </ins>
          </p>

          <p className="border-t border-dashed border-[var(--fx-ink)]/25 pt-2 text-[11px] font-medium text-[var(--fx-ink-muted)]">
            {note}
          </p>
        </div>
      </div>
    </div>
  );
}

function ConfirmVignette() {
  const { header, status, subline } =
    SITE_CONTENT.howItWorks.vignettes.confirm;

  return (
    <div
      aria-hidden="true"
      className="flex h-[176px] w-full items-center justify-center select-none"
    >
      {/* Editorial approval ticket plaque */}
      <div className="w-full max-w-[264px] xl:max-w-[310px] rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow-sm overflow-hidden">
        <div className="border-b-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] px-3.5 py-2">
          <p className="text-[10px] font-extrabold tracking-[0.09em] text-[var(--fx-ink)]">
            {header}
          </p>
        </div>

        <div className="flex items-center gap-3 px-4 py-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[7px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] fx-editorial-shadow-xs">
            <Check className="h-4 w-4 text-[var(--fx-ink)]" strokeWidth={2.6} />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-bold leading-snug text-[var(--fx-ink)]">
              {status}
            </p>
            <p className="text-[12px] leading-snug text-[var(--fx-ink-muted)] mt-0.5">
              {subline}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function renderVignette(id: StepItem['id']) {
  switch (id) {
    case 'speak':
      return <SpeakVignette />;
    case 'review':
      return <ReviewVignette />;
    case 'confirm':
      return <ConfirmVignette />;
  }
}

export function HowItWorks() {
  const { id, kicker, heading, steps } = SITE_CONTENT.howItWorks;

  return (
    <section
      id={id}
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-16 border-t border-[var(--fx-ink-line)] py-20 sm:py-24 lg:py-28"
    >
      <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14">
        <Reveal>
          <div className="mb-12 sm:mb-16 max-w-xl">
            <p className="text-xs sm:text-[13px] font-semibold tracking-[0.04em] text-[var(--fx-ink-muted)] mb-2.5">
              {kicker}
            </p>
            <h2
              id="how-it-works-heading"
              className="text-[28px] sm:text-[34px] xl:text-[38px] font-extrabold tracking-[-0.025em] leading-[1.15] text-[var(--fx-ink)]"
            >
              {heading}
            </h2>
          </div>
        </Reveal>

        {/* Three steps: thin horizontal ink connector on desktop, vertical connector on mobile */}
        <ol className="relative grid grid-cols-1 gap-10 lg:grid-cols-3 lg:gap-12 xl:gap-16">
          {/* Desktop horizontal ink connector line aligned across the step number track */}
          <div
            aria-hidden="true"
            className="pointer-events-none hidden lg:block absolute left-[16px] right-[16px] top-[205px] h-[1.5px] bg-[var(--fx-ink)]/85"
          />

          {steps.map((step, index) => (
            <li key={step.id} className="relative">
              <Reveal delay={index * 0.08} className="flex h-full flex-col">
                {/* Original HTML/CSS graphic vignette */}
                <div className="mb-4">{renderVignette(step.id)}</div>

                {/* Step node along the connecting line */}
                <div className="relative z-10 mb-5 flex items-center gap-3">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)] text-[12px] font-bold tabular-nums text-[var(--fx-ink)]">
                    {step.number}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-[1.5px] flex-1 bg-[var(--fx-ink)]/25 lg:hidden"
                  />
                </div>

                {/* Editorial step copy */}
                <h3 className="text-[21px] sm:text-[22px] font-bold tracking-[-0.02em] text-[var(--fx-ink)] mb-2">
                  {step.title}
                </h3>
                <p className="text-[15px] sm:text-[16px] leading-[1.6] text-[var(--fx-ink-muted)] max-w-[32ch]">
                  {step.description}
                </p>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
