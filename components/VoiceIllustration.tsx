'use client';

import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';

const SPEAKERS = [
  { id: 'ta', name: 'Tamil', native: 'தமிழ்', font: '"Noto Sans Tamil"', text: 'எனக்கு ஒரு மாற்றம் செய்யணும்.' },
  { id: 'hi', name: 'Hindi', native: 'हिन्दी', font: '"Noto Sans Devanagari"', text: 'मुझे एक बदलाव करना है।' },
  { id: 'ml', name: 'Malayalam', native: 'മലയാളം', font: '"Noto Sans Malayalam"', text: 'എനിക്ക് ഒരു മാറ്റം വരുത്തണം.' },
  { id: 'te', name: 'Telugu', native: 'తెలుగు', font: '"Noto Sans Telugu"', text: 'నేను ఒక మార్పు చేయాలి.' },
  { id: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', font: '"Noto Sans Kannada"', text: 'ನಾನು ಒಂದು ಬದಲಾವಣೆ ಮಾಡಬೇಕು.' },
  { id: 'bn', name: 'Bengali', native: 'বাংলা', font: '"Noto Sans Bengali"', text: 'আমার একটা পরিবর্তন করতে হবে।' },
] as const;

const ENGLISH_MEANING = {
  id: 'en',
  name: 'English',
  native: 'English',
  font: '',
  text: 'I need to make a change.',
} as const;

const LISTENERS = [...SPEAKERS, ENGLISH_MEANING];

type Listener = (typeof LISTENERS)[number];

function pickListener(excludeId: string, avoidId?: string): Listener {
  const pool = LISTENERS.filter((l) => l.id !== excludeId && l.id !== avoidId);
  const fallback = pool.length > 0 ? pool : LISTENERS.filter((l) => l.id !== excludeId);
  const safePool = fallback.length > 0 ? fallback : LISTENERS;
  return safePool[Math.floor(Math.random() * safePool.length)] ?? ENGLISH_MEANING;
}

import { SITE_CONTENT } from '@/lib/content';

export function VoiceIllustration() {
  const {
    regionLabel,
    cardLabel,
    languageDirection,
    spokenSlip,
    understoodSlip,
    waveformBars,
  } = SITE_CONTENT.voiceIllustration;
  void languageDirection;
  void spokenSlip;

  const [pair, setPair] = useState<{ index: number; listener: Listener }>({
    index: 0,
    listener: SPEAKERS[1],
  });
  const [paused, setPaused] = useState(false);
  const active = SPEAKERS[pair.index] ?? SPEAKERS[0];
  const listener = pair.listener;

  const shuffleListener = useCallback(() => {
    setPair((current) => {
      const currentSpeaker = SPEAKERS[current.index] ?? SPEAKERS[0];
      return {
        ...current,
        listener: pickListener(currentSpeaker.id, current.listener.id),
      };
    });
  }, []);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => {
      setPair((current) => {
        const nextIndex = (current.index + 1) % SPEAKERS.length;
        const nextActive = SPEAKERS[nextIndex] ?? SPEAKERS[0];
        return {
          index: nextIndex,
          listener:
            current.listener.id === nextActive.id
              ? pickListener(nextActive.id)
              : current.listener,
        };
      });
    }, 3200);
    return () => clearInterval(t);
  }, [paused]);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(shuffleListener, 4700);
    return () => clearInterval(t);
  }, [paused, shuffleListener]);

  const captionPrefix =
    understoodSlip.caption.split('·')[0]?.trim() ?? 'Understood';

  return (
    <figure
      aria-label={`${cardLabel}: spoken in ${active.name}, understood in ${listener.name}`}
      className="w-full rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow overflow-hidden"
      title={regionLabel}
    >
      {/* Editorial header strip — unboxed typography, zero pills */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--fx-ink-line)] px-4 py-3 sm:px-6 sm:py-3.5 xl:px-7 xl:py-4">
        <figcaption className="text-xs sm:text-[13px] xl:text-sm font-semibold tracking-[0.01em] text-[var(--fx-ink)] whitespace-nowrap">
          {cardLabel}
        </figcaption>
        <span className="text-xs xl:text-[13px] text-[var(--fx-ink-muted)] whitespace-nowrap">
          {active.name} → {listener.name}
        </span>
      </div>

      <div className="p-4 sm:p-6 xl:p-7 space-y-5 xl:space-y-6">
        {/* Inset soft lilac waveform field */}
        <div
          aria-hidden="true"
          className="relative flex h-24 sm:h-[112px] xl:h-[132px] w-full items-center justify-between gap-[3px] sm:gap-1 rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] px-3.5 sm:px-5 xl:px-6 py-4"
        >
          {waveformBars.map((heightPct, index) => {
            const duration = (2.8 + (index % 5) * 0.42).toFixed(2);
            const delay = ((index % 7) * 0.24).toFixed(2);
            const style = {
              height: `${heightPct}%`,
              '--wave-duration': `${duration}s`,
              '--wave-delay': `${delay}s`,
            } as CSSProperties;

            return (
              <span
                key={index}
                style={style}
                className="fx-wave-bar block flex-1 max-w-[6px] xl:max-w-[7px] min-w-[3px] rounded-full bg-[var(--fx-ink)]/85"
              />
            );
          })}
        </div>

        {/* Pair of read-only conversation slips */}
        <div className="space-y-3.5 xl:space-y-4">
          {/* Spoken slip with speech-bubble pointer */}
          <div className="relative rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)] px-4 py-3.5 sm:px-5 sm:py-4 xl:px-6 xl:py-5">
            {/* Pure CSS pointer notch pointing toward the waveform */}
            <span
              aria-hidden="true"
              className="absolute -top-[7px] left-6 h-3 w-3 rotate-45 border-l-[1.5px] border-t-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)]"
            />
            <p className="text-[12px] xl:text-[13px] font-medium text-[var(--fx-ink-muted)] mb-1.5">
              Spoken · {active.name}
            </p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={active.id}
                lang={active.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
                style={{ fontFamily: active.font }}
                className="text-[17px] sm:text-[19px] xl:text-[21px] font-semibold leading-[1.65] text-[var(--fx-ink)] break-words"
              >
                “{active.text}”
              </motion.p>
            </AnimatePresence>
          </div>

          {/* Meaning slip, shown in the other person's language */}
          <div
            className="rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow-xs overflow-hidden sm:ml-5 xl:ml-7"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            <div
              aria-hidden="true"
              className="h-1.5 w-full border-b border-[var(--fx-ink)] bg-[var(--fx-gold)]"
            />
            <div className="px-4 py-3.5 sm:px-5 sm:py-4 xl:px-6 xl:py-5">
              <div className="flex items-center justify-between gap-3 mb-1">
                <p className="text-[12px] xl:text-[13px] font-medium text-[var(--fx-ink-muted)]">
                  {captionPrefix} · {listener.name}
                </p>
                <button
                  type="button"
                  onClick={shuffleListener}
                  aria-label={`Show the meaning in another language, currently ${listener.name}`}
                  className="fx-focus rounded-[6px] border-[1.5px] border-[var(--fx-ink)] px-2 py-[2px] text-[11px] font-semibold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]"
                >
                  <span aria-hidden="true" className="mr-1">↻</span>
                  their language
                </button>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.p
                  key={listener.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3, delay: 0.1 }}
                  lang={listener.id}
                  style={{ fontFamily: listener.font || undefined }}
                  className="text-[17px] sm:text-[19px] xl:text-[21px] font-semibold leading-[1.45] text-[var(--fx-ink)] break-words"
                >
                  “{listener.text}”
                </motion.p>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}
