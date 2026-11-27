'use client';

import Image from 'next/image';
import { SITE_CONTENT } from '@/lib/content';
import beforeTheCutLogoImg from '@/Before the Cut logo lockup.png';

const BEFORE_THE_CUT_LOGO_LIGHT = '/assets/before-the-cut-logo-light.png';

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
      {isDark ? (
        <Image
          src={BEFORE_THE_CUT_LOGO_LIGHT}
          alt={SITE_CONTENT.brand.name}
          width={2172}
          height={724}
          referrerPolicy="no-referrer"
          className="h-12 max-w-[290px] sm:h-14 sm:max-w-[330px] w-auto object-contain transition-transform duration-200 group-hover:-translate-y-0.5"
        />
      ) : (
        <Image
          src={beforeTheCutLogoImg}
          alt={SITE_CONTENT.brand.name}
          referrerPolicy="no-referrer"
          className="h-10 max-w-[190px] w-auto object-contain transition-transform duration-200 group-hover:-translate-y-0.5"
        />
      )}
    </a>
  );
}
