"use client";

import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';

const SCRIPT: Record<string, string> = {
  unknown: '✦', 'ta-IN': 'த', 'en-IN': 'A', 'hi-IN': 'हि', 'ml-IN': 'മ', 'te-IN': 'తె', 'kn-IN': 'ಕ', 'bn-IN': 'বা',
};

/** Round badge showing the chosen language's script. */
export function ScriptBadge({ code }: { code: string }) {
  return (
    <motion.span
      key={code}
      aria-hidden="true"
      initial={{ scale: 0.6, rotate: -20 }}
      animate={{ scale: 1, rotate: 0 }}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] text-[15px] font-black leading-none text-[var(--fx-lilac-ink)] shadow-[1.5px_2px_0_0_var(--fx-ink)]"
    >
      {SCRIPT[code] ?? '✦'}
    </motion.span>
  );
}

/** Short gold tape measure that fills toward the clip limit, ending at a cut mark. */
export function ClipTape({ elapsed, max, recording }: { elapsed: number; max: number; recording: boolean }) {
  const pct = Math.min(100, (Math.max(0, elapsed) / max) * 100);
  return (
    <div aria-hidden="true" className="mx-auto flex w-64 items-center gap-1.5">
      <div className="relative h-3 flex-1 overflow-hidden rounded-[2px] border border-[var(--fx-ink)] bg-[var(--fx-gold)]/35">
        <div className={`h-full transition-[width] duration-500 ${recording ? 'bg-[var(--fx-gold)]' : 'bg-[var(--fx-gold)]/70'}`} style={{ width: `${pct}%` }} />
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="absolute top-0 h-1.5 w-px bg-[var(--fx-ink)]/70" style={{ left: `${(i / 5) * 100}%` }} />
        ))}
      </div>
      <span className="text-[10px] font-black text-[var(--fx-silk)]">✂</span>
    </div>
  );
}

const SAMPLES = [
  'Blouse · add gold border on neck · Friday 5pm',
  'Kurta · shorten sleeves 2 in · don’t cut yet',
  'Saree fall · stitch edge · pickup tomorrow',
];

/** Paper ticket edge where spoken words are "stitched" in as text. */
export function TicketPreviewStrip({ recording, transcribing, demo }: { recording: boolean; transcribing: boolean; demo: boolean }) {
  const reduce = useReducedMotion();
  const [idx, setIdx] = useState(0);
  const [chars, setChars] = useState(reduce ? SAMPLES[0]!.length : 0);
  const line = recording ? 'Listening… words will be stitched onto the ticket' : transcribing ? 'Turning voice into ticket text…' : demo ? (SAMPLES[idx] ?? '') : 'Next clip will be added to this ticket';

  useEffect(() => {
    if (recording || transcribing || !demo) return;
    if (reduce) { setChars((SAMPLES[idx] ?? '').length); return; }
    setChars(0);
    let n = 0;
    const type = setInterval(() => {
      n += 1;
      setChars(n);
      if (n >= (SAMPLES[idx] ?? '').length) clearInterval(type);
    }, 55);
    const next = setTimeout(() => setIdx((i) => (i + 1) % SAMPLES.length), 5200);
    return () => { clearInterval(type); clearTimeout(next); };
  }, [idx, recording, transcribing, demo, reduce]);

  const shown = recording || transcribing || !demo ? line : line.slice(0, chars);
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto mt-2 flex max-w-xl items-center gap-2 overflow-hidden rounded-[3px] border-[1.5px] border-dashed border-[var(--fx-ink)]/45 bg-[var(--fx-cream-card)] px-3 py-1.5 text-left"
    >
      <span className="shrink-0 rounded-[3px] bg-[var(--fx-ink)] px-1.5 text-[9px] font-black uppercase tracking-wider text-[var(--fx-cream)]">Ticket</span>
      <p className="min-w-0 truncate font-mono text-[11px] font-semibold text-[var(--fx-ink)]">
        {shown}
        <span className="ml-0.5 inline-block motion-safe:animate-pulse text-[var(--fx-silk)]">│</span>
      </p>
    </div>
  );
}
