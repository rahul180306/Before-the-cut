"use client";

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ScissorsMark } from '@/components/ScissorsMark';
import { HOLD_LINES } from '@/components/SewingScene';

/* ---------- 1. tape-measure strip + pattern frame for the sign-in card ---------- */
export function TapeStrip() {
  return (
    <div aria-hidden="true" className="absolute -top-3 left-6 right-6 flex h-6 items-end overflow-hidden rounded-[3px] border border-[var(--fx-ink)] bg-[var(--fx-gold)] px-1 shadow-[2px_2px_0_0_var(--fx-ink)]">
      {Array.from({ length: 40 }).map((_, i) => (
        <span key={i} className="relative flex-1">
          <span className="block w-px bg-[var(--fx-ink)]" style={{ height: i % 5 === 0 ? 12 : 6 }} />
          {i % 5 === 0 && <span className="absolute -top-[11px] left-0.5 text-[7px] font-bold text-[var(--fx-ink)]">{i}</span>}
        </span>
      ))}
    </div>
  );
}

export function CutLineFrame() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute -inset-3 rounded-[20px] border-2 border-dashed border-[var(--fx-ink)]/35">
      <ScissorsMark className="absolute -left-3 top-1/2 h-6 w-6 -translate-y-1/2 rotate-90 bg-[var(--fx-cream)] text-[var(--fx-ink)]" showBar={false} snip />
      <span className="absolute -bottom-2.5 right-8 bg-[var(--fx-cream)] px-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--fx-ink-muted)]">cut here</span>
    </div>
  );
}

/* ---------- 2. pinned order ticket ---------- */
export function TicketPreview() {
  const reduce = useReducedMotion();
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setBeat((b) => b + 1), 4200);
    return () => clearInterval(t);
  }, [reduce]);
  return (
    <motion.div
      aria-hidden="true"
      style={{ transformOrigin: '50% 0%' }}
      animate={reduce ? {} : { rotate: [5, 8, 5] }}
      transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
      className="pointer-events-none absolute -right-2 -top-40 hidden w-60 lg:block xl:-right-10"
    >
      <span className="absolute left-1/2 -top-2 z-10 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-[var(--fx-ink)] bg-[var(--fx-gold)] shadow-[1px_2px_0_0_var(--fx-ink)]" />
      <div className="relative rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-4 pt-5 text-[var(--fx-ink)] fx-editorial-shadow [background-image:repeating-linear-gradient(transparent_0_19px,var(--fx-ink-line)_19px_20px)]">
        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--fx-ink-muted)]">
          <span>Order ticket</span><span className="font-mono">TKT-42</span>
        </div>
        <p className="mt-2 font-serif text-lg italic leading-tight">Silk blouse · 36</p>
        <p className="text-xs text-[var(--fx-ink-muted)]">Customer · Meena R.</p>
        <AnimatePresence mode="wait">
          <motion.p
            key={beat}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            className="mt-2 flex items-center gap-1.5 rounded-[6px] border border-[var(--fx-ink)]/20 bg-[var(--fx-gold)]/30 px-2 py-1 text-xs font-semibold"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--fx-silk)]" />
            Add a gold border on the neck
          </motion.p>
        </AnimatePresence>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[11px] font-semibold">Due Fri · 5 pm</span>
          <motion.span
            key={`s${beat}`}
            initial={{ scale: 1.8, opacity: 0, rotate: -20 }}
            animate={{ scale: 1, opacity: 1, rotate: -9 }}
            transition={{ delay: 0.5, type: 'spring', stiffness: 400, damping: 14 }}
            className="rounded-[4px] border-2 border-[var(--fx-silk)] px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[var(--fx-silk)]"
          >
            Hold before cut
          </motion.span>
        </div>
      </div>
    </motion.div>
  );
}

/* ---------- 3. voice bubble ---------- */
export function VoiceBubble() {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setI((n) => (n + 1) % HOLD_LINES.length), 3200);
    return () => clearInterval(t);
  }, [reduce]);
  const line = HOLD_LINES[i]!;
  return (
    <div className="relative mt-2 max-w-md rounded-[16px] rounded-bl-[4px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] p-4 shadow-[3px_3px_0_0_var(--fx-ink)]">
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--fx-lilac-ink)]">
        <span className="flex h-5 items-end gap-[2px]" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((b) => (
            <motion.span
              key={b}
              className="w-[3px] rounded-full bg-[var(--fx-lilac-ink)]"
              animate={reduce ? { height: 8 } : { height: [4, 16, 6, 12, 4] }}
              transition={{ duration: 1, repeat: Infinity, delay: b * 0.12 }}
            />
          ))}
        </span>
        Voice note · {line.name}
      </div>
      <AnimatePresence mode="wait">
        <motion.p
          key={line.id}
          lang={line.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.35 }}
          style={{ fontFamily: line.font }}
          className="mt-2 text-lg font-semibold text-[var(--fx-lilac-ink)]"
        >
          {line.text}
        </motion.p>
      </AnimatePresence>
      <p className="mt-1 text-xs text-[var(--fx-lilac-ink)]/75">→ “Add a gold border on the neck.”</p>
    </div>
  );
}

/* ---------- 6. background: silk band, tape marks, spools ---------- */
function Spool({ className, color }: { className: string; color: string }) {
  return (
    <motion.svg
      viewBox="0 0 40 56"
      className={className}
      animate={{ y: [0, -10, 0], rotate: [0, 6, 0] }}
      transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
    >
      <rect x="4" y="2" width="32" height="6" rx="2" fill="var(--fx-ink)" />
      <rect x="4" y="48" width="32" height="6" rx="2" fill="var(--fx-ink)" />
      <rect x="8" y="8" width="24" height="40" fill={color} />
      {[14, 20, 26, 32, 38, 44].map((y) => (
        <line key={y} x1="8" x2="32" y1={y} y2={y - 3} stroke="var(--fx-ink)" strokeOpacity=".25" />
      ))}
    </motion.svg>
  );
}

export function SignInDecor() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -left-24 top-[46%] h-40 w-[140%] -rotate-3 bg-[var(--fx-silk)]/10 [background-image:radial-gradient(var(--fx-gold)_1.4px,transparent_1.6px)] [background-size:22px_22px]" />
      <div className="absolute inset-y-0 left-0 w-5 border-r border-[var(--fx-ink-line)] [background-image:repeating-linear-gradient(to_bottom,var(--fx-ink-line)_0_1px,transparent_1px_12px)]" />
      <Spool className="absolute left-6 bottom-10 hidden h-14 w-10 opacity-70 md:block" color="var(--fx-silk)" />
      <Spool className="absolute right-[4%] bottom-24 hidden h-12 w-9 opacity-70 md:block" color="var(--fx-gold)" />
      <Spool className="absolute right-8 top-24 hidden h-10 w-7 opacity-50 xl:block" color="var(--fx-lilac-deep)" />
    </div>
  );
}
