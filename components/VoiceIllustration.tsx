import type { CSSProperties } from 'react';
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

  return (
    <figure
      aria-label={regionLabel}
      className="w-full rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow overflow-hidden"
    >
      {/* Editorial header strip — unboxed typography, zero pills */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--fx-ink-line)] px-4 py-3 sm:px-6 sm:py-3.5 xl:px-7 xl:py-4">
        <figcaption className="text-xs sm:text-[13px] xl:text-sm font-semibold tracking-[0.01em] text-[var(--fx-ink)] whitespace-nowrap">
          {cardLabel}
        </figcaption>
        <span className="text-xs xl:text-[13px] text-[var(--fx-ink-muted)] whitespace-nowrap">
          {languageDirection}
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
          {/* Spoken Tamil slip with speech-bubble pointer */}
          <div className="relative rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)] px-4 py-3.5 sm:px-5 sm:py-4 xl:px-6 xl:py-5">
            {/* Pure CSS pointer notch pointing toward the waveform */}
            <span
              aria-hidden="true"
              className="absolute -top-[7px] left-6 h-3 w-3 rotate-45 border-l-[1.5px] border-t-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)]"
            />
            <p className="text-[12px] xl:text-[13px] font-medium text-[var(--fx-ink-muted)] mb-1.5">
              {spokenSlip.caption}
            </p>
            <p
              lang={spokenSlip.lang}
              className="font-tamil text-[17px] sm:text-[19px] xl:text-[21px] font-semibold leading-[1.65] text-[var(--fx-ink)] break-words"
            >
              “{spokenSlip.text}”
            </p>
          </div>

          {/* Fine ink flow tick between slips */}
          <div aria-hidden="true" className="flex items-center pl-6">
            <span className="block h-3 w-[1.5px] bg-[var(--fx-ink)]/45" />
          </div>

          {/* English meaning slip with restrained golden accent bar at top */}
          <div className="rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow-xs overflow-hidden sm:ml-5 xl:ml-7">
            <div
              aria-hidden="true"
              className="h-1.5 w-full border-b border-[var(--fx-ink)] bg-[var(--fx-gold)]"
            />
            <div className="px-4 py-3.5 sm:px-5 sm:py-4 xl:px-6 xl:py-5">
              <p className="text-[12px] xl:text-[13px] font-medium text-[var(--fx-ink-muted)] mb-1">
                {understoodSlip.caption}
              </p>
              <p
                lang={understoodSlip.lang}
                className="text-[17px] sm:text-[19px] xl:text-[21px] font-semibold leading-[1.45] text-[var(--fx-ink)]"
              >
                “{understoodSlip.text}”
              </p>
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}
