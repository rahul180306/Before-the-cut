"use client";

import { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useScroll, useTransform, useReducedMotion, type MotionValue } from 'motion/react';
import { SITE_CONTENT, type StepItem } from '@/lib/content';
import { Reveal } from './MotionWrapper';
import { useLocale } from '@/components/LocaleProvider';

const IMAGES: Record<StepItem['id'], string> = {
  measure: '/assets/steps/measure.png',
  translate: '/assets/steps/translate.png',
  ticket: '/assets/steps/ticket.png',
  stitch: '/assets/steps/stitch.png',
};

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return desktop;
}

function StepPanel({ step, progress, index, total }: { step: StepItem; progress?: MotionValue<number>; index: number; total: number }) {
  const center = index / (total - 1);
  const still = useMotionValue(center);
  const source = progress ?? still;
  const near = (v: number) => Math.max(0, 1 - Math.abs(v - center) / 0.3);
  const opacity = useTransform(source, (v) => 0.35 + 0.65 * near(v));
  const y = useTransform(source, (v) => 40 * (1 - near(v)));
  const img = (
    <img
      src={IMAGES[step.id]}
      alt={step.imageAlt}
      loading="lazy"
      className="h-full max-h-[60vh] w-auto max-w-full object-contain"
    />
  );
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-8 lg:flex-row lg:gap-14 px-4 sm:px-8 lg:px-16">
      <div className="relative flex flex-1 items-center justify-center lg:h-[64vh]">
        <span aria-hidden className="pointer-events-none absolute left-0 top-0 select-none font-serif italic text-[140px] lg:text-[220px] leading-none text-[var(--fx-ink)]/[0.05]">{step.number}</span>
        <div aria-hidden className="absolute aspect-square w-[78%] max-w-[480px] rounded-full bg-[var(--fx-gold)]/15" />
        <div className="relative flex h-full items-center">
          {progress ? <motion.div style={{ opacity, y }} className="flex h-full items-center">{img}</motion.div> : img}
          <StepBubble step={step} />
        </div>
      </div>
      <div className="max-w-md flex-1">
        <span className="font-serif italic text-[64px] lg:text-[96px] leading-none text-[var(--fx-gold)] [-webkit-text-stroke:1.5px_var(--fx-ink)]">
          {step.number}
        </span>
        <h3 className="mt-3 text-[26px] lg:text-[34px] font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]">{step.title}</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {step.roles.map((r) => (
            <span key={r} className="rounded-full border border-[var(--fx-ink)]/20 bg-[var(--fx-ink)]/[0.04] px-3 py-1 text-[12px] font-semibold text-[var(--fx-ink)]">{r}</span>
          ))}
        </div>
        <p className="mt-4 text-[16px] lg:text-[18px] leading-[1.65] text-[var(--fx-ink-muted)]">{step.description}</p>
        <div className="mt-5 flex items-baseline gap-3 border-l-[3px] border-[var(--fx-gold)] pl-4">
          <span className="font-serif text-[34px] font-bold leading-none text-[var(--fx-ink)]">{step.stat.value}</span>
          <span className="text-[14px] text-[var(--fx-ink-muted)]">{step.stat.label}</span>
        </div>
        <p className="mt-6 text-[13px] font-semibold tracking-[0.04em] text-[var(--fx-ink)]/70">{step.next} →</p>
      </div>
    </div>
  );
}

function StepBubble({ step }: { step: StepItem }) {
  const base = 'absolute -right-2 bottom-6 lg:-right-10 max-w-[240px] rounded-2xl border border-[var(--fx-ink)]/15 bg-[var(--fx-cream-card)] p-3 shadow-lg text-[var(--fx-ink)]';
  const item = (i: number) => ({ initial: { opacity: 0, y: 8 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: false }, transition: { delay: 0.25 + i * 0.3 } });
  if (step.id === 'translate') {
    return (
      <div className={base}>
        <div className="mb-2 flex h-4 items-end gap-[3px]" aria-hidden>
          {[6, 12, 9, 15, 7, 11, 5].map((h, i) => (
            <motion.span key={i} className="w-[3px] rounded bg-[var(--fx-gold)]" animate={{ height: [h, h / 2.5, h] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.08 }} />
          ))}
        </div>
        {step.bubble.map((t, i) => (
          <motion.p key={t} {...item(i)} className={i ? "mt-1 font-['Noto_Sans_Tamil'] text-[13px] font-semibold" : 'text-[12px] text-[var(--fx-ink-muted)]'}>{t}</motion.p>
        ))}
      </div>
    );
  }
  if (step.id === 'stitch') {
    return (
      <motion.div {...item(0)} className={`${base} flex items-center gap-2`}>
        <span className="grid h-6 w-6 place-items-center rounded-full bg-[oklch(0.62_0.15_150)] text-[13px] font-bold text-[var(--fx-cream-card)]">✓</span>
        <span className="text-[13px] font-semibold">{step.bubble[0]}</span>
      </motion.div>
    );
  }
  return (
    <div className={`${base} flex flex-wrap gap-1.5`}>
      {step.bubble.map((t, i) => (
        <motion.span key={t} {...item(i)} className="rounded-full bg-[var(--fx-gold)]/25 px-2.5 py-1 text-[12px] font-semibold">
          {step.id === 'ticket' && i > 0 ? '✓ ' : ''}{t}
        </motion.span>
      ))}
    </div>
  );
}

function Heading() {
  const { t } = useLocale();
  return (
    <div className="max-w-xl text-left">
      <p className="text-[13px] sm:text-[15px] font-semibold tracking-[0.04em] text-[var(--fx-ink-muted)] mb-2.5">
        {t('landing.howKicker')}
      </p>
      <h2 id="how-it-works-heading" className="text-[32px] sm:text-[42px] xl:text-[50px] font-extrabold tracking-[-0.03em] leading-[1.08] text-[var(--fx-ink)]">
        {t('landing.howHeading')}
      </h2>
    </div>
  );
}

function useLocalizedSteps(): StepItem[] {
  const { t } = useLocale();
  const base = SITE_CONTENT.howItWorks.steps;
  return [
    {
      ...base[0],
      title: t('landing.step1Title'),
      description: t('landing.step1Desc'),
      roles: [t('landing.step1Role1'), t('landing.step1Role2')],
      stat: { value: base[0].stat.value, label: t('landing.step1Stat') },
      next: t('landing.step1Next'),
    },
    {
      ...base[1],
      title: t('landing.step2Title'),
      description: t('landing.step2Desc'),
      roles: [t('landing.step2Role1'), t('landing.step2Role2')],
      stat: { value: base[1].stat.value, label: t('landing.step2Stat') },
      next: t('landing.step2Next'),
    },
    {
      ...base[2],
      title: t('landing.step3Title'),
      description: t('landing.step3Desc'),
      roles: [t('landing.step3Role1'), t('landing.step3Role2')],
      stat: { value: base[2].stat.value, label: t('landing.step3Stat') },
      next: t('landing.step3Next'),
    },
    {
      ...base[3],
      title: t('landing.step4Title'),
      description: t('landing.step4Desc'),
      roles: [t('landing.step4Role1'), t('landing.step4Role2')],
      stat: { value: base[3].stat.value, label: t('landing.step4Stat') },
      next: t('landing.step4Next'),
    },
  ];
}

function HorizontalSteps({ steps }: { steps: StepItem[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const x = useTransform(scrollYProgress, [0, 1], ['0%', `-${((steps.length - 1) / steps.length) * 100}%`]);
  const bar = useTransform(scrollYProgress, [0, 1], ['0%', '100%']);
  return (
    <div ref={ref} style={{ height: `${steps.length * 100}vh` }} className="relative">
      <div className="sticky top-0 flex h-screen flex-col overflow-hidden pt-20 pb-8">
        <div className="mx-auto w-full max-w-[1600px] px-12 xl:px-14">
          <div className="flex flex-col items-start gap-6 lg:flex-row lg:items-center lg:gap-16">
            <div className="shrink-0"><Heading /></div>
            <div className="relative ml-10 mr-20 h-[3px] w-full flex-1 self-center rounded bg-[var(--fx-ink)]/15">
              <motion.div style={{ width: bar }} className="absolute inset-y-0 left-0 rounded bg-[var(--fx-ink)]" />
              {steps.map((s, i) => (
                <div key={s.id} style={{ left: `${(i / (steps.length - 1)) * 100}%` }} className="absolute top-1/2 flex -translate-x-1/2 -translate-y-[7px] flex-col items-center">
                  <span className="h-3.5 w-3.5 rounded-full border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)]" />
                  <span className="mt-2 whitespace-nowrap text-[12px] font-semibold text-[var(--fx-ink)]">{s.number} · {s.title}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <motion.ol style={{ x, width: `${steps.length * 100}%` }} className="flex flex-1">
          {steps.map((step, i) => (
            <li key={step.id} className="h-full" style={{ width: `${100 / steps.length}%` }}>
              <StepPanel step={step} progress={scrollYProgress} index={i} total={steps.length} />
            </li>
          ))}
        </motion.ol>
      </div>
    </div>
  );
}

export function HowItWorks() {
  const { id } = SITE_CONTENT.howItWorks;
  const steps = useLocalizedSteps();
  const desktop = useIsDesktop();
  const reduced = useReducedMotion();
  const horizontal = desktop && !reduced;

  return (
    <section id={id} aria-labelledby="how-it-works-heading" className="scroll-mt-16 border-t border-[var(--fx-ink-line)]">
      {horizontal ? (
        <HorizontalSteps steps={steps} />
      ) : (
        <div className="mx-auto max-w-[1600px] px-4 sm:px-8 py-20 sm:py-24">
          <Reveal><div className="mb-12"><Heading /></div></Reveal>
          <ol className="space-y-20">
            {steps.map((step, i) => (
              <li key={step.id}>
                <Reveal delay={i * 0.05}>
                  <StepPanel step={step} index={i} total={steps.length} />
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
