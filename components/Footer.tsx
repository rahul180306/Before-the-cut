import type { CSSProperties } from 'react';
import { ArrowUp } from 'lucide-react';
import { SITE_CONTENT } from '@/lib/content';
import { BrandMark } from './BrandMark';

interface FooterBar {
  heightPct: number;
  color: string;
  duration: string;
  delay: string;
  hideOnSmall: boolean;
}

function buildFooterWaveform(count = 73): FooterBar[] {
  const center = (count - 1) / 2;
  const bars: FooterBar[] = [];

  // Charcoal edge (#36332F) -> soft lilac center (#EEDBFF)
  const edgeRgb = [54, 51, 47];
  const lilacRgb = [238, 219, 255];

  for (let i = 0; i < count; i++) {
    const dist = Math.abs(i - center) / center; // 0 at center, 1 at edge
    // Smooth Gaussian-style bell envelope with organic speech modulation
    const bell = Math.exp(-Math.pow(dist * 2.45, 2));
    const secondary = Math.exp(-Math.pow((dist - 0.58) * 5.2, 2)) * 0.22;
    const harmonic = 0.72 + 0.28 * Math.abs(Math.sin(i * 1.15 + 0.6));
    const heightPct = Math.round(
      Math.max(10, Math.min(100, (bell * 0.92 + secondary + 0.09) * harmonic * 100))
    );

    // Non-linear color blend so edges stay subtle charcoal and center glows lilac
    const colorWeight = Math.pow(Math.max(0, 1 - dist * 1.18), 1.65);
    const r = Math.round(edgeRgb[0] + (lilacRgb[0] - edgeRgb[0]) * colorWeight);
    const g = Math.round(edgeRgb[1] + (lilacRgb[1] - edgeRgb[1]) * colorWeight);
    const b = Math.round(edgeRgb[2] + (lilacRgb[2] - edgeRgb[2]) * colorWeight);

    bars.push({
      heightPct,
      color: `rgb(${r}, ${g}, ${b})`,
      duration: `${(3.1 + (i % 5) * 0.45).toFixed(2)}s`,
      delay: `${((i % 9) * 0.22).toFixed(2)}s`,
      hideOnSmall: i % 2 === 1,
    });
  }

  return bars;
}

const FOOTER_WAVEFORM_BARS = buildFooterWaveform(73);

export function Footer() {
  const { backToTopLabel, backToTopHref } = SITE_CONTENT.footer;

  return (
    <footer className="bg-[var(--fx-charcoal)] text-[var(--fx-cream)]">
      {/* Dedicated narrow waveform space — completely separated from footer text */}
      <div
        aria-hidden="true"
        className="w-full overflow-hidden pt-14 pb-12 sm:pt-20 sm:pb-16"
      >
        <div className="mx-auto flex h-20 sm:h-24 xl:h-28 max-w-[1600px] items-center justify-between gap-[3px] sm:gap-[5px] px-4 sm:px-8 lg:px-12 xl:px-14">
          {FOOTER_WAVEFORM_BARS.map((bar, index) => {
            const style = {
              height: `${bar.heightPct}%`,
              backgroundColor: bar.color,
              '--wave-duration': bar.duration,
              '--wave-delay': bar.delay,
            } as CSSProperties;

            return (
              <span
                key={index}
                style={style}
                className={`fx-wave-bar w-[2px] sm:w-[2.5px] rounded-full ${
                  bar.hideOnSmall ? 'hidden sm:block' : 'block'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Minimal closing footer row */}
      <div className="mx-auto max-w-[1600px] px-4 sm:px-8 lg:px-12 xl:px-14">
        <div className="flex items-center justify-between gap-4 border-t border-[var(--fx-charcoal-line)] py-7 sm:py-9">
          <BrandMark variant="dark" />

          <a
            href={backToTopHref}
            className="fx-focus-dark group inline-flex items-center gap-1.5 py-2 text-[13px] sm:text-sm font-medium tracking-[0.01em] text-[var(--fx-charcoal-muted)] whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[var(--fx-lilac)]"
          >
            <span>{backToTopLabel}</span>
            <ArrowUp
              className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5"
              strokeWidth={2}
              aria-hidden="true"
            />
          </a>
        </div>
      </div>
    </footer>
  );
}
