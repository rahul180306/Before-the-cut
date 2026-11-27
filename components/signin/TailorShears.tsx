'use client';

import { motion, useReducedMotion } from 'motion/react';

/** Long tailoring shears: big loop handles, long tapered blades, snipping. */
export function TailorShears({ className = '' }: { className?: string }) {
  const reduce = useReducedMotion();
  const anim = (dir: 1 | -1) =>
    reduce ? {} : { rotate: [0, 7 * dir, 0] };
  const t = { duration: 0.9, repeat: Infinity, repeatDelay: 0.6, ease: 'easeInOut' as const };
  return (
    <svg viewBox="0 0 120 40" preserveAspectRatio="xMidYMid meet" aria-hidden="true" className={`overflow-visible ${className}`}>
      {/* top half: handle loop + lower blade edge */}
      <motion.g style={{ originX: '46px', originY: '20px' }} animate={anim(-1)} transition={t}>
        <ellipse cx="16" cy="11" rx="11" ry="7" fill="none" stroke="currentColor" strokeWidth="3.5" />
        <path d="M25 13 L44 16 L116 21 L44 25 L38 23 Z" fill="currentColor" />
      </motion.g>
      {/* bottom half: larger finger loop + upper blade edge */}
      <motion.g style={{ originX: '46px', originY: '20px' }} animate={anim(1)} transition={t}>
        <ellipse cx="14" cy="30" rx="12" ry="7.5" fill="none" stroke="currentColor" strokeWidth="3.5" />
        <path d="M24 27 L44 24 L116 19 L44 15 L38 17 Z" fill="currentColor" opacity="0.85" />
      </motion.g>
      <circle cx="46" cy="20" r="2.6" fill="var(--fx-ink)" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
