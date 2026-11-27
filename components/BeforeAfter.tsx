'use client';

import { useRef } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { useState } from 'react';
import { SITE_CONTENT } from '@/lib/content';
import { ScissorsMark } from '@/components/ScissorsMark';

type Side = { label: string; points: readonly { title: string; text: string }[]; ticket: readonly string[]; stamp: string; outcome: string };

function Card({ side, good, progress, reduced }: { side: Side; good: boolean; progress: MotionValue<number>; reduced: boolean }) {
  const [p, setP] = useState(reduced ? 1 : 0);
  useMotionValueEvent(progress, 'change', (v) => !reduced && setP(v));
  const line = useTransform(progress, [0, 0.85], ['0%', '100%']);
  const n = side.points.length;
  const shown = (i: number) => reduced || p > 0.1 + (i / n) * 0.6;
  const stampOn = reduced || p > 0.8;
  const accent = good ? 'var(--fx-gold)' : 'oklch(0.58 0.2 27)';
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border-[1.5px] p-6 sm:p-8 ${good ? 'border-[var(--fx-ink)] bg-[var(--fx-cream-card)] shadow-[6px_6px_0_0_var(--fx-gold)]' : 'border-[var(--fx-ink)]/25 bg-[var(--fx-ink)]/[0.04] grayscale-[30%]'}`}
    >
      <p className={`flex items-center gap-2.5 text-[13px] font-bold uppercase tracking-[0.12em] ${good ? 'text-[var(--fx-ink)]' : 'text-[var(--fx-ink-muted)]'}`}>
        {side.label.split(' ')[0]}
        <ScissorsMark className="h-[15px] shrink-0" />
        {side.label.split(' ').slice(1).join(' ')}
      </p>
      <div className="relative mt-6 pl-8">
        <div className="absolute left-[7px] top-1 bottom-1 w-[2px] rounded bg-[var(--fx-ink)]/10" />
        <motion.div style={{ height: reduced ? '100%' : line, background: accent }} className="absolute left-[7px] top-1 w-[2px] rounded" />
        <ol className="space-y-6">
          {side.points.map((pt, i) => (
            <motion.li key={pt.title} animate={{ opacity: shown(i) ? 1 : 0.25, x: shown(i) ? 0 : 8 }} transition={{ duration: 0.4 }} className="relative">
              <span className="absolute -left-8 top-1 grid h-4 w-4 place-items-center rounded-full border-[1.5px] border-[var(--fx-ink)] text-[9px] font-bold" style={{ background: shown(i) ? accent : 'var(--fx-cream)' }}>
                {good ? '✓' : '!'}
              </span>
              <h3 className="text-[18px] sm:text-[20px] font-extrabold text-[var(--fx-ink)]">{pt.title}</h3>
              <p className="mt-1 text-[15px] leading-[1.6] text-[var(--fx-ink-muted)]">{pt.text}</p>
            </motion.li>
          ))}
        </ol>
      </div>
      <div className="mt-7 flex flex-wrap items-center gap-1.5 rounded-xl border border-dashed border-[var(--fx-ink)]/30 p-3">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--fx-ink-muted)]">Order ticket</span>
        {side.ticket.map((t, i) => (
          <span key={t} className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${good ? 'bg-[var(--fx-gold)]/30 text-[var(--fx-ink)]' : 'bg-[var(--fx-ink)]/[0.07] text-[var(--fx-ink-muted)]'}`}>
            {good && i > 0 ? '✓ ' : ''}{t}
          </span>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <p className="text-[16px] font-semibold text-[var(--fx-ink)]">{side.outcome}</p>
        <motion.span
          initial={false}
          animate={stampOn ? { opacity: 1, scale: 1, rotate: good ? -6 : 8 } : { opacity: 0, scale: 1.8, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 18 }}
          className="shrink-0 rounded-md border-[3px] px-3 py-1 font-serif text-[18px] sm:text-[22px] font-bold tracking-[0.08em]"
          style={{ borderColor: accent, color: good ? 'var(--fx-ink)' : accent, background: good ? 'color-mix(in oklab, var(--fx-gold) 25%, transparent)' : 'transparent' }}
        >
          {side.stamp}
        </motion.span>
      </div>
    </div>
  );
}

export function BeforeAfter() {
  const { kicker, heading, without, with: withIt } = SITE_CONTENT.beforeAfter;
  const ref = useRef<HTMLElement>(null);
  const reduced = !!useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 75%', 'end 85%'] });
  return (
    <section ref={ref} aria-labelledby="before-after-heading" className="border-t border-[var(--fx-ink-line)]">
      <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14 py-20 sm:py-28">
        <p className="text-[13px] sm:text-[15px] font-semibold tracking-[0.04em] text-[var(--fx-ink-muted)] mb-2.5">{kicker}</p>
        <h2 id="before-after-heading" className="text-[32px] sm:text-[42px] xl:text-[50px] font-extrabold tracking-[-0.03em] leading-[1.05] text-[var(--fx-ink)]">{heading}</h2>
        <div className="mt-8 flex items-center gap-4">
          <ScissorsMark snip className="h-8 sm:h-10 shrink-0 text-[var(--fx-ink)]" />
          <span className="h-[2px] w-full flex-1 rounded-[2px] bg-[repeating-linear-gradient(90deg,var(--fx-ink-line)_0_13px,transparent_13px_25px)]" />
        </div>
        <div className="mt-10 grid gap-8 lg:grid-cols-2 lg:gap-10">
          <Card side={without} good={false} progress={scrollYProgress} reduced={reduced} />
          <Card side={withIt} good progress={scrollYProgress} reduced={reduced} />
        </div>
      </div>
    </section>
  );
}
