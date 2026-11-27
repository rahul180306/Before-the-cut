'use client';

import { useState } from 'react';
import Image from 'next/image';
const t1 = { url: '/assets/characters/t1.png' };
const t2 = { url: '/assets/characters/t2.png' };
const t3 = { url: '/assets/characters/t3.png' };
const t4 = { url: '/assets/characters/t4.png' };
const t5 = { url: '/assets/characters/t5.png' };
const t6 = { url: '/assets/characters/t6.png' };
const t7 = { url: '/assets/characters/t7.png' };
const t8 = { url: '/assets/characters/t8.png' };
const t9 = { url: '/assets/characters/t9.png' };
const t10 = { url: '/assets/characters/t10.png' };
const t11 = { url: '/assets/characters/t11.png' };
const t12 = { url: '/assets/characters/t12.png' };

// Each figure is trimmed to its own outline, so its width-to-height ratio is
// what decides how much of the line it takes up. Growing each slot by that
// ratio makes the twelve figures tile edge to edge across the whole line.
const CHARACTERS = [
  { src: t1, w: 1072, h: 1324 },
  { src: t2, w: 1059, h: 1316 },
  { src: t3, w: 1289, h: 1206 },
  { src: t4, w: 1197, h: 1172 },
  { src: t5, w: 1054, h: 1195 },
  { src: t6, w: 1232, h: 1198 },
  { src: t7, w: 1069, h: 1310 },
  { src: t8, w: 1269, h: 1179 },
  { src: t9, w: 1033, h: 1164 },
  { src: t10, w: 1312, h: 1184 },
  { src: t11, w: 1303, h: 1178 },
  { src: t12, w: 1143, h: 1176 },
];

const TOTAL_RATIO = CHARACTERS.reduce((sum, c) => sum + c.w / c.h, 0);

export function CharacterLine() {
  const [active, setActive] = useState<number | null>(null);

  return (
    <div
      role="group"
      aria-label="Illustrated tailors and customers"
      className="absolute inset-x-0 bottom-0 z-10 flex justify-start overflow-x-auto overflow-y-hidden overscroll-x-contain pt-10 [scrollbar-width:thin] min-[860px]:justify-center"
    >
      <div
        className="pointer-events-auto flex w-full min-w-[860px] flex-none items-stretch"
        style={{ aspectRatio: String(TOTAL_RATIO) }}
      >
        {CHARACTERS.map((c, i) => {
          const on = active === i;
          return (
            <button
              key={i}
              type="button"
              aria-label={`Character ${i + 1}`}
              aria-pressed={on}
              onClick={() => setActive(on ? null : i)}
              style={{ flexGrow: c.w / c.h, flexBasis: 0 }}
              className={`fx-focus relative min-w-0 origin-bottom transition-transform duration-300 ease-out motion-reduce:transition-none [-webkit-tap-highlight-color:transparent] hover:z-10 hover:-translate-y-3 hover:scale-110 ${on ? 'z-10 -translate-y-3 scale-110' : ''}`}
            >
              <Image
                src={c.src.url}
                alt=""
                width={c.w}
                height={c.h}
                sizes="(max-width: 860px) 84px, 10vw"
                referrerPolicy="no-referrer"
                className="block h-full w-full object-cover object-bottom pointer-events-none"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
