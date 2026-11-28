"use client";


import React, { useEffect, useRef, useState } from 'react';

interface AudioWaveformProps {
  stream: MediaStream | null;
  isRecording: boolean;
  compact?: boolean;
}

const FULL_BAR_COUNT = 32;
const COMPACT_BAR_COUNT = 18;
const IDLE_BAR_LEVEL = 0.08;

function makeIdleBars(count: number): number[] {
  return Array.from({ length: count }, () => IDLE_BAR_LEVEL);
}

export function AudioWaveform({
  stream,
  isRecording,
  compact = false,
}: AudioWaveformProps) {
  const barCount = compact ? COMPACT_BAR_COUNT : FULL_BAR_COUNT;
  const [bars, setBars] = useState<number[]>(() => makeIdleBars(FULL_BAR_COUNT));
  const [reducedMotion, setReducedMotion] = useState(false);
  const [staticLevel, setStaticLevel] = useState(0);

  const rafRef = useRef<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(mq.matches);
    const id = window.setTimeout(update, 0);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => {
        window.clearTimeout(id);
        mq.removeEventListener('change', update);
      };
    }
    mq.addListener(update);
    return () => {
      window.clearTimeout(id);
      mq.removeListener(update);
    };
  }, []);

  useEffect(() => {
    if (!isRecording || !stream) {
      return;
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext
        : undefined;

    if (!AudioCtx) {
      const id = window.setTimeout(() => setStaticLevel(0.35), 0);
      return () => window.clearTimeout(id);
    }

    let audioCtx: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let cancelled = false;

    try {
      audioCtx = new AudioCtx();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);
    } catch {
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
      const id = window.setTimeout(() => setStaticLevel(0.35), 0);
      return () => window.clearTimeout(id);
    }

    const bufferLength = analyser.fftSize;
    const dataArray = new Uint8Array(bufferLength);

    const sampleRmsLevel = (): number => {
      if (!analyser) return IDLE_BAR_LEVEL;
      analyser.getByteTimeDomainData(dataArray);
      let sumSquares = 0;
      for (let i = 0; i < bufferLength; i += 1) {
        const centered = ((dataArray[i] ?? 128) - 128) / 128;
        sumSquares += centered * centered;
      }
      const rms = Math.sqrt(sumSquares / bufferLength);
      return Math.min(1, Math.max(0.1, rms * 3.4));
    };

    if (reducedMotion) {
      intervalRef.current = setInterval(() => {
        if (cancelled) return;
        setStaticLevel(sampleRmsLevel());
      }, 350);
    } else {
      let lastPush = 0;
      const tick = (now: number) => {
        if (cancelled) return;
        if (now - lastPush >= 65) {
          lastPush = now;
          const level = sampleRmsLevel();
          setBars((prev) => {
            const sized =
              prev.length === barCount ? prev : makeIdleBars(barCount);
            return [...sized.slice(1), level];
          });
        }
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
    }

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      try {
        source?.disconnect();
      } catch {
        // Ignore teardown error
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
    };
  }, [barCount, isRecording, reducedMotion, stream]);

  const active = isRecording && Boolean(stream);
  const displayBars = active
    ? bars.length === barCount
      ? bars
      : makeIdleBars(barCount)
    : makeIdleBars(barCount);

  if (reducedMotion) {
    const pct = active ? Math.round(Math.max(12, staticLevel * 100)) : 0;
    return (
      <div
        aria-hidden="true"
        className={`w-full ${compact ? 'max-w-[140px]' : 'max-w-2xl mx-auto'}`}
      >
        <div
          className={`w-full overflow-hidden rounded-[6px] border border-[var(--fx-ink)]/25 bg-[var(--fx-cream-card)] ${
            compact ? 'h-2.5' : 'h-3.5'
          }`}
        >
          <div
            className={`h-full transition-[width] duration-200 ${
              active ? 'bg-[var(--fx-ink)]' : 'bg-[var(--fx-ink)]/15'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative flex items-center justify-center gap-[3px] sm:gap-1 ${compact ? '' : "before:absolute before:inset-x-0 before:top-1/2 before:border-t-2 before:border-dashed before:border-[var(--fx-ink)]/20 before:content-['']"} ${
        compact ? 'h-7' : 'h-12 sm:h-14'
      } w-full ${compact ? 'max-w-[150px]' : 'max-w-2xl mx-auto'}`}
    >
      {displayBars.map((level, index) => {
        const isLeading = active && index === displayBars.length - 1;
        const heightPct = active
          ? Math.max(14, Math.min(100, Math.round(level * 100)))
          : 12;
        return (
          <span
            key={index}
            className={`rounded-full transition-[height] duration-75 ${compact ? 'w-[3px]' : 'w-[3px] sm:w-1'} ${
              isLeading
                ? 'bg-red-700'
                : active
                  ? 'bg-[var(--fx-silk)]'
                  : 'bg-[var(--fx-silk)]/25'
            }`}
            style={{ height: `${heightPct}%` }}
          />
        );
      })}
    </div>
  );
}
