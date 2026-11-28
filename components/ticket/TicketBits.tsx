"use client";

import { motion } from 'motion/react';

/** Punched tear-off holes down the edge of an order slip. */
export const PERFORATION =
  '[background-image:radial-gradient(circle,var(--fx-cream)_3.5px,transparent_4px)] [background-size:10px_16px] [background-repeat:repeat-y] [background-position:center]';

/** Old instruction: faded cotton weave. */
export const FADED_SWATCH =
  'bg-[var(--fx-cream)] [background-image:repeating-linear-gradient(45deg,var(--fx-ink-line)_0_1px,transparent_1px_7px)]';

/** New instruction: magenta silk tint with small gold dots. */
export const SILK_SWATCH =
  'bg-[color-mix(in_oklab,var(--fx-silk)_12%,var(--fx-cream-card))] [background-image:radial-gradient(circle,color-mix(in_oklab,var(--fx-gold)_70%,transparent)_1.2px,transparent_1.6px)] [background-size:14px_14px]';

/** Gold tape-measure strip with tick marks. */
export function TapeMeasure({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`h-3 w-full bg-[var(--fx-gold)] [background-image:repeating-linear-gradient(90deg,var(--fx-ink)_0_1px,transparent_1px_8px),repeating-linear-gradient(90deg,var(--fx-ink)_0_1.5px,transparent_1.5px_40px)] [background-size:100%_35%,100%_70%] [background-repeat:no-repeat] ${className}`}
    />
  );
}

/** Green "Ready to cut" stamp once the latest instruction is confirmed. */
export function ReadyStamp() {
  return (
    <motion.span
      aria-hidden="true"
      initial={{ scale: 1.8, opacity: 0, rotate: 16 }}
      animate={{ scale: 1, opacity: 1, rotate: 5 }}
      transition={{ delay: 0.2, type: 'spring', stiffness: 420, damping: 14 }}
      className="inline-flex items-center gap-1.5 rounded-[5px] border-[2.5px] border-[#1E6B2C] bg-[var(--fx-cream-card)] px-2.5 py-1 text-[11px] font-black uppercase tracking-wider text-[#1E6B2C] sm:text-xs"
    >
      ✓ Ready to cut
    </motion.span>
  );
}
