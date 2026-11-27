'use client';

import { SITE_CONTENT } from '@/lib/content';
import beforeTheCutLogoImg from '@/Before the Cut logo lockup.png';
const beforeTheCutLogo = beforeTheCutLogoImg.src;
const beforeTheCutLogoLight = { url: '/assets/before-the-cut-logo-light.png' };

interface BrandMarkProps {
  variant?: 'light' | 'dark';
}

export function BrandMark({ variant = 'light' }: BrandMarkProps) {
  const isDark = variant === 'dark';

  return (
    <a
      href={SITE_CONTENT.brand.homeHref}
      aria-label={`${SITE_CONTENT.brand.name} — Back to top`}
      className={`group inline-flex items-center whitespace-nowrap shrink-0 py-1.5 transition-opacity duration-150 hover:opacity-85 ${
        isDark ? 'fx-focus-dark' : 'fx-focus'
      }`}
    >
      {/* Same wordmark as the header logo; the dark version ships as a light cream file */}
      <img
        src={isDark ? beforeTheCutLogoLight.url : beforeTheCutLogo}
        alt={SITE_CONTENT.brand.name}
        referrerPolicy="no-referrer"
        className={`w-auto object-contain transition-transform duration-200 group-hover:-translate-y-0.5 ${
          isDark ? 'h-12 max-w-[290px] sm:h-14 sm:max-w-[330px]' : 'h-10 max-w-[190px]'
        }`}
      />
    </a>
  );
}
