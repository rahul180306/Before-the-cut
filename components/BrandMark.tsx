import { SITE_CONTENT } from '@/lib/content';

interface BrandMarkProps {
  variant?: 'light' | 'dark';
}

export function BrandMark({ variant = 'light' }: BrandMarkProps) {
  const isDark = variant === 'dark';

  return (
    <a
      href={SITE_CONTENT.brand.homeHref}
      aria-label={`${SITE_CONTENT.brand.name} — Back to top`}
      className={`group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 py-1.5 transition-opacity duration-150 hover:opacity-85 ${
        isDark ? 'fx-focus-dark text-[var(--fx-cream)]' : 'fx-focus text-[var(--fx-ink)]'
      }`}
    >
      {/* Original ink-line geometric editorial mark (pure HTML/CSS) */}
      <span
        aria-hidden="true"
        className={`relative grid place-items-center w-6 h-6 sm:w-7 sm:h-7 rounded-[5px] border-[1.5px] transition-transform duration-200 group-hover:-translate-y-0.5 ${
          isDark
            ? 'border-[var(--fx-cream)]/80 bg-[var(--fx-charcoal)]'
            : 'border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow-xs'
        }`}
      >
        {/* Crossed ink petals */}
        <span
          className={`absolute w-3.5 h-[1.5px] ${
            isDark ? 'bg-[var(--fx-lilac)]' : 'bg-[var(--fx-ink)]'
          }`}
        />
        <span
          className={`absolute w-[1.5px] h-3.5 ${
            isDark ? 'bg-[var(--fx-lilac)]' : 'bg-[var(--fx-ink)]'
          }`}
        />
        <span
          className={`absolute w-3 h-[1.5px] rotate-45 ${
            isDark ? 'bg-[var(--fx-cream)]/70' : 'bg-[var(--fx-ink)]/75'
          }`}
        />
        <span
          className={`absolute w-3 h-[1.5px] -rotate-45 ${
            isDark ? 'bg-[var(--fx-cream)]/70' : 'bg-[var(--fx-ink)]/75'
          }`}
        />
        {/* Core editorial seed */}
        <span
          className={`relative z-10 w-2 h-2 rounded-[2px] border-[1.5px] ${
            isDark
              ? 'border-[var(--fx-charcoal)] bg-[var(--fx-lilac)]'
              : 'border-[var(--fx-ink)] bg-[var(--fx-gold)]'
          }`}
        />
      </span>

      <span className="text-[17px] sm:text-[19px] font-extrabold tracking-[-0.03em] leading-none">
        Flower
        <span
          className={
            isDark
              ? 'font-serif italic font-normal text-[1.12em] text-[var(--fx-lilac)] ml-[1px]'
              : 'font-serif italic font-normal text-[1.12em] ml-[1px]'
          }
        >
          X
        </span>
      </span>
    </a>
  );
}
