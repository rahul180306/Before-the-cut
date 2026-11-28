"use client";

import type { CSSProperties } from 'react';

/**
 * The scissors from the "Before the Cut" wordmark, traced out of the logo file
 * into vector paths so it can be recoloured and animated anywhere on the page.
 * The little capsule is the purple bar the blades cut.
 */
const SCISSORS = [
  'M88.0,305.5 72.0,305.5 54.0,301.5 45.0,297.5 30.5,286.0 24.5,278.0 18.5,262.0 18.5,245.0 24.5,228.0 32.5,216.0 45.0,203.5 73.0,186.5 110.0,175.5 151.0,171.5 160.0,168.5 163.5,165.0 150.0,159.5 106.0,158.5 81.0,153.5 62.0,146.5 48.0,138.5 27.5,120.0 16.5,99.0 14.5,86.0 15.5,75.0 22.5,56.0 39.0,38.5 62.0,28.5 87.0,26.5 105.0,29.5 134.0,41.5 149.0,51.5 167.5,70.0 179.5,88.0 191.5,113.0 202.0,123.5 215.0,122.5 302.0,87.5 360.0,67.5 385.0,61.5 393.5,62.0 384.0,72.5 351.0,96.5 266.5,149.0 370.0,151.5 402.0,156.5 409.0,158.5 410.5,160.0 409.0,161.5 373.0,170.5 215.0,199.5 201.5,209.0 174.5,252.0 150.0,278.5 121.0,296.5 104.0,302.5Z',
  'M124.5,132.0 132.0,130.5 142.0,125.5 149.5,118.0 152.5,111.0 152.5,100.0 146.5,86.0 131.0,70.5 113.0,60.5 94.0,55.5 78.0,55.5 69.0,57.5 62.0,60.5 52.5,68.0 45.5,83.0 46.5,94.0 53.5,107.0 62.0,115.5 76.0,124.5 92.0,130.5 102.0,132.5Z',
  'M213.5,177.0 220.0,174.5 223.5,171.0 226.5,164.0 226.5,158.0 220.0,148.5 214.0,145.5 207.0,145.5 202.0,147.5 196.5,153.0 194.5,165.0 196.5,170.0 202.0,175.5 207.0,177.5Z',
  'M89.5,276.0 105.0,273.5 123.0,265.5 132.0,259.5 146.5,245.0 155.5,227.0 155.5,217.0 147.0,205.5 138.0,201.5 126.0,199.5 104.0,201.5 75.0,213.5 56.5,230.0 50.5,241.0 48.5,249.0 49.5,257.0 53.5,264.0 59.0,269.5 70.0,274.5Z',
  'M436.0,136.5 427.0,136.5 423.0,134.5 417.5,129.0 415.5,123.0 415.5,50.0 422.0,40.5 429.0,37.5 434.0,37.5 442.0,41.5 447.5,52.0 447.5,121.0 443.5,131.0Z',
];

interface ScissorsMarkProps {
  className?: string;
  /** Include the small purple bar between the blades. Default true. */
  showBar?: boolean;
  /** Rock the blades open and closed. Default false. */
  snip?: boolean;
  style?: CSSProperties;
}

export function ScissorsMark({ className = '', showBar = true, snip = false, style }: ScissorsMarkProps) {
  return (
    <svg
      viewBox="10 22 442 288"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className={`h-[1em] w-auto overflow-visible ${snip ? 'fx-snip' : ''} ${className}`}
      style={style}
    >
      {SCISSORS.slice(0, showBar ? 5 : 4).map((d, i) => (
        <path
          key={d.slice(0, 14)}
          d={d}
          fill={i === 4 ? 'var(--fx-lilac-deep)' : 'currentColor'}
          fillRule="evenodd"
          clipRule="evenodd"
        />
      ))}
    </svg>
  );
}
