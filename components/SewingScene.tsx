"use client";

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export const HOLD_LINES = [
  { id: 'ta', name: 'Tamil', font: 'Noto Sans Tamil', text: 'கழுத்துல தங்க பார்டர் சேருங்க.' },
  { id: 'hi', name: 'Hindi', font: 'Noto Sans Devanagari', text: 'गले पर सुनहरी किनारी लगा दो।' },
  { id: 'ml', name: 'Malayalam', font: 'Noto Sans Malayalam', text: 'കഴുത്തിൽ സ്വർണ്ണ കര ചേർക്കൂ.' },
  { id: 'te', name: 'Telugu', font: 'Noto Sans Telugu', text: 'మెడకు బంగారు అంచు వేయండి.' },
  { id: 'kn', name: 'Kannada', font: 'Noto Sans Kannada', text: 'ಕುತ್ತಿಗೆಗೆ ಚಿನ್ನದ ಅಂಚು ಹಾಕಿ.' },
  { id: 'bn', name: 'Bengali', font: 'Noto Sans Bengali', text: 'গলায় সোনালি পাড় লাগিয়ে দিন।' },
];

// phase 0: stitching, 1: voice message arrives while stitching continues
const PHASE_MS = [2600, 4200];
const NEEDLE_X = 412;
const TILE = 40;
const HEM = (() => {
  let d = 'M-3000 171 L3800 171 L3800 182';
  for (let x = 3800; x > -3000; x -= 30) d += ` Q${x - 15} ${x % 60 === 0 ? 189 : 184} ${x - 30} 182`;
  return d + ' Z';
})();

const SKIN = '#a8704b';
const SKIN_DARK = '#5e3a24';

function Scene({ phase }: { phase: number }) {
  const stitching = true;
  const voice = phase >= 1;
  const loop = { duration: 0.22, repeat: Infinity, ease: 'easeInOut' as const };
  return (
    <svg viewBox="0 0 800 220" preserveAspectRatio="xMidYMax meet" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id="sw-silk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c2409a" />
          <stop offset="0.35" stopColor="#a02a80" />
          <stop offset="0.7" stopColor="#7e1d66" />
          <stop offset="1" stopColor="#9b2c7d" />
        </linearGradient>
        <linearGradient id="sw-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a3a3e" />
          <stop offset="1" stopColor="#141416" />
        </linearGradient>
        <linearGradient id="sw-kurta" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4eee2" />
          <stop offset="1" stopColor="#d6ccb8" />
        </linearGradient>
        <linearGradient id="sw-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset="0.5" stopColor="#e9b93c" />
          <stop offset="1" stopColor="#a8761c" />
        </linearGradient>
        <pattern id="sw-buti" x="0" y="151" width="40" height="15" patternUnits="userSpaceOnUse">
          <path d="M14 11 C10 11 9 7 12 5 C15 3 19 4 19 7 C19 10 16 12 13 13 C15 12 16 10 15 9 Z" fill="url(#sw-gold)" />
          <circle cx="13.5" cy="7.5" r="1" fill="#8e2672" />
          <circle cx="33" cy="4" r="0.9" fill="#ffe7a8" />
          <circle cx="30" cy="11" r="0.7" fill="#ffe7a8" opacity="0.8" />
        </pattern>
        <pattern id="sw-temple" x="0" y="0" width="8" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 5 L4 0.5 L8 5 Z" fill="url(#sw-gold)" />
        </pattern>
        <pattern id="sw-temple-down" x="0" y="0" width="8" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 0 L4 4.5 L8 0 Z" fill="url(#sw-gold)" />
        </pattern>
        <pattern id="sw-weave" width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 1 H4" stroke="#ffffff" strokeWidth="0.5" opacity="0.10" />
          <path d="M1 0 V4" stroke="#000000" strokeWidth="0.5" opacity="0.12" />
        </pattern>
        <linearGradient id="sw-folds" x1="0" y1="0" x2="90" y2="0" spreadMethod="repeat" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#000" stopOpacity="0.18" />
          <stop offset="0.3" stopColor="#fff" stopOpacity="0.14" />
          <stop offset="0.55" stopColor="#000" stopOpacity="0.05" />
          <stop offset="1" stopColor="#000" stopOpacity="0.18" />
        </linearGradient>
        <linearGradient id="sw-wood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7a5534" />
          <stop offset="1" stopColor="#5e4028" />
        </linearGradient>
        <clipPath id="sw-sewn"><rect x="0" y="0" width={NEEDLE_X} height="220" /></clipPath>
      </defs>

      {/* table */}
      <rect x="-3000" y="170" width="6800" height="12" fill="url(#sw-wood)" />
      <rect x="-3000" y="170" width="6800" height="1.5" fill="#a07a52" />
      <rect x="-3000" y="182" width="6800" height="60" fill="#4a3220" />
      <rect x="-3000" y="182" width="6800" height="3" fill="#000" opacity="0.3" />

      {/* cloth feeding left under the needle */}
      <ellipse cx="400" cy="172" rx="3400" ry="2.5" fill="#000" opacity="0.35" />
      <motion.g animate={stitching ? { x: [0, -TILE] } : { x: 0 }} transition={stitching ? { duration: 0.9, repeat: Infinity, ease: 'linear' } : { duration: 0.2 }}>
        <path d="M-3000 147 C-2000 145 0 148 400 146 S2800 147 3800 146 L3800 172 L-3000 172 Z" fill="url(#sw-silk)" />
        <rect x="-3000" y="145" width="6800" height="27" fill="url(#sw-folds)" />
        <rect x="-3000" y="145" width="6800" height="27" fill="url(#sw-weave)" />
        {/* zari border: gold bands with temple-tower triangles, buti motifs in the field */}
        <rect x="-3000" y="146" width="6800" height="3" fill="url(#sw-gold)" />
        <rect x="-3000" y="149" width="6800" height="4" fill="url(#sw-temple-down)" />
        <rect x="-3000" y="153" width="6800" height="13" fill="url(#sw-buti)" />
        <rect x="-3000" y="166" width="6800" height="4" fill="url(#sw-temple)" />
        <rect x="-3000" y="170" width="6800" height="2" fill="url(#sw-gold)" />
        {/* cloth spills over the table's front edge with a soft wavy hem */}
        <path d={HEM} fill="#7d2063" />
        <rect x="-3000" y="179" width="6800" height="1.5" fill="url(#sw-gold)" opacity="0.8" />
        <path d={HEM} fill="url(#sw-folds)" />
        <path d={HEM} fill="url(#sw-weave)" />
        {Array.from({ length: 23 }, (_, i) => (
          <g key={i} />
        ))}
        <g clipPath="url(#sw-sewn)">
          {Array.from({ length: 46 }, (_, i) => (
            <rect key={i} x={i * (TILE / 2)} y="158.6" width="10" height="1.6" rx="1" fill="#fdf3dc" />
          ))}
        </g>
      </motion.g>

      {/* phone on the table */}
      <g transform="translate(232 128)">
        <rect width="26" height="44" rx="5" fill="#111" stroke="#555" />
        <motion.rect x="3" y="5" width="20" height="32" rx="2" animate={{ fill: voice ? '#e5d9ff' : '#2a2a30' }} />
        {voice && [0, 1, 2].map((i) => (
          <motion.circle key={i} cx="13" cy="20" r="14" fill="none" stroke="#e5d9ff" strokeWidth="2"
            initial={{ scale: 0.6, opacity: 0.9 }} animate={{ scale: 2.4, opacity: 0 }}
            transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.45 }} style={{ originX: '13px', originY: '20px' }} />
        ))}
      </g>

      {/* sewing machine */}
      <rect x="370" y="160" width="200" height="12" rx="3" fill="url(#sw-body)" />
      <path d="M520 160 L520 70 C520 58 530 52 542 52 L552 52 C562 52 568 60 568 70 L568 160 Z" fill="url(#sw-body)" />
      <path d="M392 64 C392 56 398 52 406 52 L552 52 L552 84 L432 84 L432 122 L394 122 Z" fill="url(#sw-body)" />
      <path d="M440 64 C470 60 500 60 530 66" fill="none" stroke="#d8b04a" strokeWidth="3" strokeLinecap="round" />
      <path d="M446 74 q10 -8 20 0 q10 8 20 0" fill="none" stroke="#d8b04a" strokeWidth="1.6" />
      <text x="536" y="120" fontSize="9" fill="#d8b04a" fontFamily="serif" transform="rotate(-90 536 120)">FlowerX</text>
      {/* hand wheel */}
      <motion.g style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} animate={stitching ? { rotate: 360 } : { rotate: 0 }}
        transition={stitching ? { duration: 0.9, repeat: Infinity, ease: 'linear' } : { duration: 0.3 }}>
        <circle cx="578" cy="76" r="18" fill="#2a2a2e" stroke="#d8b04a" strokeWidth="2" />
        <path d="M578 60 L578 92 M562 76 L594 76" stroke="#d8b04a" strokeWidth="2" />
      </motion.g>
      {/* needle bar + presser foot */}
      <motion.g animate={stitching ? { y: [0, 12, 0] } : { y: 0 }} transition={stitching ? loop : { duration: 0.2 }}>
        <rect x={NEEDLE_X - 2} y="118" width="4" height="18" fill="#bdbab5" />
        <path d={`M${NEEDLE_X} 136 L${NEEDLE_X} 146`} stroke="#e8e6e2" strokeWidth="1.4" />
      </motion.g>
      <motion.g animate={{ y: 0 }} transition={{ duration: 0.3 }}>
        <rect x={NEEDLE_X + 6} y="120" width="3" height="22" fill="#9a9792" />
        <rect x={NEEDLE_X - 4} y="142" width="22" height="4" rx="1" fill="#9a9792" />
      </motion.g>
      {/* thread spool */}
      <rect x="500" y="40" width="10" height="12" fill="#f2c94c" />

      {/* elderly tailor: white kurta, measuring tape, grey hair, glasses, moustache */}
      <g>
        <rect x="648" y="168" width="84" height="8" rx="2" fill="#5a3e28" />
        {/* hunched torso */}
        <path d="M652 172 C648 146 652 120 664 108 C674 100 702 98 714 104 C728 112 734 136 730 172 Z" fill="url(#sw-kurta)" stroke="#b8ad98" strokeWidth="1" />
        <path d="M716 108 C726 120 730 140 728 168" fill="none" stroke="#a89c86" strokeWidth="5" opacity="0.35" />
        <path d="M672 130 C684 136 700 136 712 130 M668 150 C684 156 702 156 718 150" fill="none" stroke="#a89c86" strokeWidth="1" opacity="0.6" />
        <path d="M684 102 L686 128" stroke="#a89c86" strokeWidth="1.2" />
        <circle cx="686" cy="112" r="1.3" fill="#8a7f6c" /><circle cx="686" cy="120" r="1.3" fill="#8a7f6c" />
        {/* measuring tape draped around the neck */}
        <path d="M676 100 C674 120 672 140 670 158" fill="none" stroke="#e8c547" strokeWidth="4.5" />
        <path d="M700 100 C702 118 700 136 696 150" fill="none" stroke="#e8c547" strokeWidth="4.5" />
        <path d="M676 108 h3 M675 116 h3 M674 124 h3 M673 132 h3 M672 140 h3 M671 148 h3 M701 108 h-3 M701 116 h-3 M700 124 h-3 M699 132 h-3 M698 140 h-3" stroke="#6b5310" strokeWidth="0.8" />
        {/* arms: kurta sleeves to the elbow, thin aged forearms */}
        <motion.g animate={stitching ? { x: [0, -3, 0] } : { x: 0 }} transition={stitching ? { duration: 0.9, repeat: Infinity } : { duration: 0.2 }}>
          <path d="M668 116 C650 128 624 140 600 146" fill="none" stroke="#ece4d4" strokeWidth="15" strokeLinecap="round" />
          <path d="M604 146 C584 150 560 153 538 154" fill="none" stroke={SKIN} strokeWidth="8" strokeLinecap="round" />
          <path d="M590 148 C578 150 566 152 552 153" fill="none" stroke={SKIN_DARK} strokeWidth="0.8" opacity="0.5" />
          <path d="M538 150 C530 149 524 151 522 154 C524 157 530 158 538 158 Z" fill={SKIN} stroke={SKIN_DARK} strokeWidth="1" />
          <path d="M706 118 C690 134 660 148 620 156" fill="none" stroke="#d9cfbb" strokeWidth="14" strokeLinecap="round" />
          <path d="M624 156 C600 159 560 160 478 158" fill="none" stroke={SKIN} strokeWidth="7.5" strokeLinecap="round" />
          <path d="M478 154 C470 153 463 155 461 158 C463 161 470 162 478 162 Z" fill={SKIN} stroke={SKIN_DARK} strokeWidth="1" />
        </motion.g>
        {/* neck */}
        <path d="M680 86 L679 102 L696 102 L694 86 Z" fill={SKIN} />
        <path d="M683 92 q4 3 8 0" fill="none" stroke={SKIN_DARK} strokeWidth="0.7" opacity="0.6" />
        {/* head turning toward the phone */}
        <motion.g style={{ transformBox: 'fill-box', originX: 0.5, originY: 1 }}
          animate={phase === 0 ? { rotate: 0 } : { rotate: [0, -12, -12, 0] }}
          transition={{ duration: phase === 1 ? 3.6 : 0.4 }}>
          <ellipse cx="688" cy="68" rx="19" ry="22" fill={SKIN} stroke={SKIN_DARK} strokeWidth="1.2" />
          {/* bald crown, grey hair at the sides and back */}
          <ellipse cx="684" cy="52" rx="10" ry="4" fill="#d9a07a" opacity="0.45" />
          <path d="M694 50 C706 54 709 66 706 82 C702 80 700 72 699 64 C698 58 696 54 694 50 Z" fill="#d7d3cc" />
          <path d="M700 56 q3 8 2 18 M703 60 q2 8 0 16" fill="none" stroke="#a9a39a" strokeWidth="0.7" />
          {/* forehead wrinkles */}
          <path d="M670 56 q8 -3 16 0 M669 60 q8 -3 15 0" fill="none" stroke={SKIN_DARK} strokeWidth="0.8" opacity="0.6" />
          {/* grey eyebrow, round glasses, eye */}
          <path d="M667 63 q6 -3 11 0" fill="none" stroke="#e6e2da" strokeWidth="2" strokeLinecap="round" />
          <circle cx="673" cy="69" r="6" fill="#ffffff" fillOpacity="0.12" stroke="#c9a85a" strokeWidth="1.3" />
          <path d="M679 69 L699 68" stroke="#c9a85a" strokeWidth="1" />
          <circle cx="672" cy="69.5" r="1.6" fill="#1b1410" />
          <path d="M676 74 q2 1.5 4 0" fill="none" stroke={SKIN_DARK} strokeWidth="0.6" opacity="0.6" />
          {/* nose */}
          <path d="M668 70 C665 75 663 78 666 80 C668 81 670 80 671 79" fill={SKIN} stroke={SKIN_DARK} strokeWidth="1" />
          {/* white moustache and stubble */}
          <path d="M662 84 C664 80 670 80 674 82 C678 80 682 81 684 84 C680 86 676 85 674 84 C670 86 665 86 662 84 Z" fill="#f2efe9" />
          <path d="M668 88 C672 92 680 92 686 88" fill="none" stroke="#e6e2da" strokeWidth="2" strokeDasharray="1 1.5" opacity="0.8" />
          <path d="M684 80 C686 84 688 86 690 87" fill="none" stroke={SKIN_DARK} strokeWidth="0.7" opacity="0.6" />
          {/* ear */}
          <ellipse cx="700" cy="70" rx="3.5" ry="5.5" fill={SKIN} stroke={SKIN_DARK} strokeWidth="1" />
        </motion.g>
      </g>
    </svg>
  );
}

export function SewingScene() {
  const reduce = useReducedMotion();
  const [lang, setLang] = useState(0);
  const [phase, setPhase] = useState(reduce ? 1 : 0);

  // continuous loop: stitch, hear the correction, hold, next language
  useEffect(() => {
    if (reduce) return;
    const t = setTimeout(() => {
      if (phase < 1) setPhase(phase + 1);
      else {
        setPhase(0);
        setLang((l) => (l + 1) % HOLD_LINES.length);
      }
    }, PHASE_MS[phase]);
    return () => clearTimeout(t);
  }, [phase, reduce]);

  const line = HOLD_LINES[lang]!;

  return (
    <div
      role="img"
      aria-label="An elderly tailor keeps stitching as a voice instruction arrives on his phone"
      data-phase={phase}
      data-lang={line.id}
      className="relative block h-52 w-full sm:h-64"
    >
      <Scene phase={reduce ? 1 : phase} />

      <AnimatePresence>
        {phase >= 1 && (
          <motion.p
            key={`b-${line.id}`}
            lang={line.id}
            initial={reduce ? false : { opacity: 0, y: 8, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0 }}
            className="absolute left-[10%] top-[18%] max-w-[55%] rounded-xl rounded-bl-none bg-[var(--fx-lilac)] px-3 py-1.5 text-left text-xs text-[var(--fx-charcoal)] shadow-lg sm:text-sm"
            style={{ fontFamily: line.font }}
          >
            {line.text}
            <span className="ml-2 opacity-60">· {line.name}</span>
          </motion.p>
        )}
      </AnimatePresence>

    </div>
  );
}
