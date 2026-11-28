"use client";

import { useState } from 'react';

// Each figure is trimmed to its own outline, so its width-to-height ratio is
// what decides how much of the line it takes up. Growing each slot by that
// ratio makes the twelve figures tile edge to edge across the whole line.
const CHARACTERS = [
  { src: '/assets/characters/t1.png', w: 1072, h: 1324 },
  { src: '/assets/characters/t2.png', w: 1059, h: 1316 },
  { src: '/assets/characters/t3.png', w: 1289, h: 1206 },
  { src: '/assets/characters/t4.png', w: 1197, h: 1172 },
  { src: '/assets/characters/t5.png', w: 1054, h: 1195 },
  { src: '/assets/characters/t6.png', w: 1232, h: 1198 },
  { src: '/assets/characters/t7.png', w: 1069, h: 1310 },
  { src: '/assets/characters/t8.png', w: 1269, h: 1179 },
  { src: '/assets/characters/t9.png', w: 1033, h: 1164 },
  { src: '/assets/characters/t10.png', w: 1312, h: 1184 },
  { src: '/assets/characters/t11.png', w: 1303, h: 1178 },
  { src: '/assets/characters/t12.png', w: 1143, h: 1176 },
];

const TOTAL_RATIO = CHARACTERS.reduce((sum, c) => sum + c.w / c.h, 0);

export function CharacterLine() {
  const [active, setActive] = useState<number | null>(null);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center overflow-hidden pt-10">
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
              className={`fx-focus relative min-w-0 origin-bottom transition-transform duration-300 ease-out [-webkit-tap-highlight-color:transparent] hover:z-10 hover:-translate-y-3 hover:scale-110 ${on ? 'z-10 -translate-y-3 scale-110' : ''}`}
            >
              <img
                src={c.src}
                alt=""
                loading="lazy"
                className="block h-full w-full object-cover object-bottom pointer-events-none"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
