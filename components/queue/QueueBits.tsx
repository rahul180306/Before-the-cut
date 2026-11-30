"use client";

import { useEffect, useState } from 'react';
import { animate, motion, useReducedMotion } from 'motion/react';

/** Number that counts up from 0 when it first appears. */
export function CountUp({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const c = animate(0, value, { duration: 0.9, ease: 'easeOut', onUpdate: (v) => setShown(Math.round(v)) });
    return () => c.stop();
  }, [value, reduce]);
  return <>{reduce ? value : shown}</>;
}

/** String + punched hole drawn above a hanging tag. */
export function TagString() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute -top-5 left-1/2 flex -translate-x-1/2 flex-col items-center">
      <span className="h-4 w-px bg-[var(--fx-ink)]/60" />
      <span className="-mt-0.5 h-3 w-3 rounded-full border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)]" />
    </span>
  );
}

/** Gold push-pin for pinned order slips. */
export function GoldPin({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-3 w-3 shrink-0 rounded-full border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] shadow-[1px_1.5px_0_0_var(--fx-ink)] ${className}`}
    />
  );
}

/** "Hold before cut" rubber stamp that thumps on. */
export function HoldStamp({ className = '', big = false }: { className?: string; big?: boolean }) {
  return (
    <motion.span
      aria-hidden="true"
      initial={{ scale: 1.8, opacity: 0, rotate: -18 }}
      animate={{ scale: 1, opacity: 1, rotate: -7 }}
      transition={{ delay: 0.35, type: 'spring', stiffness: 420, damping: 14 }}
      className={`inline-flex items-center border-[var(--fx-silk)] font-black ${big ? 'gap-1.5 rounded-[5px] border-[2.5px] bg-[var(--fx-cream-card)] px-2.5 py-1 text-[11px] sm:text-xs' : 'gap-1 rounded-[4px] border-2 px-1.5 py-0.5 text-[9px]'} uppercase tracking-wider text-[var(--fx-silk)] ${className}`}
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--fx-silk)]" />
      Hold before cut
    </motion.span>
  );
}

export const RULED_PAPER =
  '[background-image:repeating-linear-gradient(transparent_0_23px,var(--fx-ink-line)_23px_24px)]';

/** Hour + minute of an ISO time in the shop's timezone, as fractional hours. */
function shopHours(iso: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h + m / 60;
}

export interface BenchPin {
  ticketId: string;
  ticketNumber: string;
  pickupDeadline: string;
  overdue: boolean;
  garment?: string;
}

const BENCH_START = 9;
const BENCH_END = 21;

type GarmentKind = 'blouse' | 'kurta' | 'saree' | 'trousers' | 'tag';

function garmentKind(g = ''): GarmentKind {
  const s = g.toLowerCase();
  if (/blouse|choli|top|shirt/.test(s)) return 'blouse';
  if (/kurta|kurti|salwar|churidar|sherwani|dress|gown|lehenga/.test(s)) return 'kurta';
  if (/saree|sari|dupatta|shawl|veshti|dhoti/.test(s)) return 'saree';
  if (/trouser|pant|jean|pyjama|skirt/.test(s)) return 'trousers';
  return 'tag';
}

function GarmentIcon({ kind }: { kind: GarmentKind }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3 shrink-0">
      {kind === 'blouse' && <path {...common} d="M5 2 2 4.5 3.5 7 5 6v7h6V6l1.5 1L14 4.5 11 2c-.5 1.2-1.7 2-3 2s-2.5-.8-3-2Z" />}
      {kind === 'kurta' && <path {...common} d="M6 1.5h4l3 2.5-1.5 2-1-.8V15h-5V5.2l-1 .8L3 4Z M8 1.5v4" />}
      {kind === 'saree' && <path {...common} d="M3 2c3 1 5 4 5 7s-1 5-1 5h6c0-4-2-9-5-12Z M3 2v12h4" />}
      {kind === 'trousers' && <path {...common} d="M4 1.5h8l1 13h-3.5L8 6l-1.5 8.5H3Z" />}
      {kind === 'tag' && <path {...common} d="M2 8 8 2h6v6l-6 6Z M11 5h.01" />}
    </svg>
  );
}

function formatClock(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).toLowerCase();
}

/** Today's bench: a tailor's table with a tape measure of shop hours and a tag hanging for each pickup due today. */
export function BenchTape({
  pins,
  now,
  timeZone,
  onOpen,
}: {
  pins: BenchPin[];
  now: Date;
  timeZone: string;
  onOpen: (ticketId: string) => void;
}) {
  const reduce = useReducedMotion();
  const pct = (h: number) => Math.min(100, Math.max(0, ((h - BENCH_START) / (BENCH_END - BENCH_START)) * 100));
  const nowPct = pct(shopHours(now.toISOString(), timeZone));
  const halfHours = Array.from({ length: (BENCH_END - BENCH_START) * 2 + 1 }, (_, i) => BENCH_START + i / 2);

  const placed = [...pins]
    .map((p) => ({ ...p, h: shopHours(p.pickupDeadline, timeZone) }))
    .sort((a, b) => a.h - b.h);
  // Alternate rows when tags sit close together so they never overlap.
  const rows = placed.reduce<{ list: number[]; lastLeft: number; currentRow: number }>(
    (acc, p) => {
      const left = pct(p.h);
      const nextRow = left - acc.lastLeft < 7 ? (acc.currentRow + 1) % 2 : 0;
      acc.list.push(nextRow);
      acc.lastLeft = left;
      acc.currentRow = nextRow;
      return acc;
    },
    { list: [], lastLeft: -100, currentRow: 0 }
  ).list;

  const byHour = new Map<number, number>();
  placed.forEach((p) => byHour.set(Math.floor(p.h), (byHour.get(Math.floor(p.h)) ?? 0) + 1));
  const rush = [...byHour.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])[0];
  const next = placed.find((p) => !p.overdue && new Date(p.pickupDeadline).getTime() >= now.getTime());

  const zones = [
    { from: 9, to: 12, label: 'Morning' },
    { from: 12, to: 17, label: 'Afternoon' },
    { from: 17, to: 21, label: 'Evening rush' },
  ];

  return (
    <section
      aria-label="Today's bench"
      className="relative mt-8 overflow-hidden rounded-[14px] border-[1.5px] border-[var(--fx-ink)] fx-editorial-shadow-xs [background-image:repeating-linear-gradient(92deg,var(--fx-wood)_0_14px,var(--fx-wood-grain)_14px_15px,var(--fx-wood)_15px_38px,var(--fx-wood-dark)_38px_39px)]"
    >
      <div className="relative m-2 rounded-[10px] border border-[var(--fx-ink)]/40 bg-[var(--fx-mat)] px-4 pb-3 pt-3 sm:m-3 sm:px-6 [background-image:linear-gradient(var(--fx-mat-line)_1px,transparent_1px),linear-gradient(90deg,var(--fx-mat-line)_1px,transparent_1px)] [background-size:16px_16px]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex sm:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <Spool count={pins.length} />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-extrabold text-[var(--fx-mat-ink)]">Today&apos;s bench</h2>
              <p className="text-xs font-semibold text-[var(--fx-mat-ink)]/80">
                {pins.length === 0
                  ? 'Bench is clear — no pickups today'
                  : `${pins.length} ${pins.length === 1 ? 'pickup' : 'pickups'} today${next ? ` · next: ${next.ticketNumber.replace(/^BTC-/, '#')} at ${formatClock(next.pickupDeadline, timeZone)}` : ''}`}
              </p>
            </div>
          </div>
          {pins.length > 0 && <p className="hidden shrink-0 text-[11px] font-bold text-[var(--fx-mat-ink)]/70 sm:block">tap a tag to open</p>}
        </div>

        {pins.length === 0 ? (
          <div className="mt-3 flex items-end gap-3">
            <SleepingCat />
            <p className="pb-2 text-xs font-semibold italic text-[var(--fx-mat-ink)]/80">The cat has the cloth today. New pickups will hang here.</p>
          </div>
        ) : null}

        <div className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:overflow-visible sm:px-0">
          <div className={`relative min-w-[620px] sm:min-w-0 ${pins.length ? 'mt-3 pt-[76px]' : 'mt-2 pt-4'} pb-6`}>
            {/* hour zones */}
            {zones.map((z) => (
              <span
                key={z.label}
                aria-hidden="true"
                className="absolute bottom-6 top-0 border-l border-dashed border-[var(--fx-mat-ink)]/25"
                style={{ left: `${pct(z.from)}%`, width: `${pct(z.to) - pct(z.from)}%` }}
              >
                <span className="absolute left-1.5 top-0 text-[9px] font-black uppercase tracking-wider text-[var(--fx-mat-ink)]/45">{z.label}</span>
              </span>
            ))}
            {rush && (
              <span
                aria-hidden="true"
                className="absolute top-3 -translate-x-1/2 rounded-full bg-[var(--fx-silk)] px-1.5 text-[9px] font-black uppercase tracking-wider text-[var(--fx-cream)]"
                style={{ left: `${pct(rush[0] + 0.5)}%` }}
              >
                rush hour
              </span>
            )}

            {/* tape measure */}
            <div className="relative">
              <span aria-hidden="true" className="absolute -left-3 top-1/2 h-6 w-3 -translate-y-1/2 rounded-l-[3px] border-[1.5px] border-r-0 border-[var(--fx-ink)] bg-[linear-gradient(180deg,#e8e6e1,#9c9a94)]" />
              <div className="relative h-6 rounded-r-[3px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)] shadow-[0_5px_6px_-3px_rgb(0_0_0/0.45)]">
                {/* stitched trail of time gone */}
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1/2 h-0 -translate-y-1/2 border-t-2 border-dashed border-[var(--fx-silk)]"
                  style={{ width: `${nowPct}%` }}
                />
                {halfHours.map((h) => {
                  const full = Number.isInteger(h);
                  return (
                    <span
                      key={h}
                      aria-hidden="true"
                      className={`absolute top-0 w-px bg-[var(--fx-ink)]/75 ${full ? 'h-full' : 'h-2'}`}
                      style={{ left: `${pct(h)}%` }}
                    >
                      {full && <span className="absolute bottom-0 left-1 text-[9px] font-bold tabular-nums text-[var(--fx-ink)]">{h > 12 ? h - 12 : h}</span>}
                    </span>
                  );
                })}
              </div>

              {/* threaded needle = now */}
              <motion.span
                aria-hidden="true"
                initial={reduce ? false : { left: '0%', opacity: 0 }}
                animate={{ left: `${nowPct}%`, opacity: 1 }}
                transition={{ duration: 1.4, ease: 'easeOut' }}
                className="absolute -top-4 -translate-x-1/2"
                style={{ left: `${nowPct}%` }}
              >
                <svg viewBox="0 0 14 52" className="h-[52px] w-3.5 overflow-visible">
                  <path d="M7 4c6 6-6 10 2 18" fill="none" stroke="var(--fx-silk)" strokeWidth="1.4" />
                  <path d="M7 2c1.8 0 2.4 1.5 2.4 4L8 48 7 51 6 48 4.6 6C4.6 3.5 5.2 2 7 2Z" fill="#d4d4d8" stroke="var(--fx-ink)" strokeWidth="1.2" />
                  <ellipse cx="7" cy="7" rx="0.9" ry="2.4" fill="var(--fx-ink)" />
                </svg>
                <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 rounded-[3px] bg-[var(--fx-ink)] px-1 text-[9px] font-black uppercase text-[var(--fx-cream)]">now</span>
              </motion.span>
            </div>

            {/* hanging garment tags */}
            {placed.map((p, i) => {
              const lift = rows[i] === 1 ? 34 : 0;
              return (
                <motion.button
                  key={p.ticketId}
                  type="button"
                  onClick={() => onOpen(p.ticketId)}
                  initial={reduce ? false : { y: -18, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.25 + i * 0.1, type: 'spring', stiffness: 360, damping: 15 }}
                  whileHover={{ y: -3 }}
                  aria-label={`Open ${p.ticketNumber}`}
                  className="fx-focus group absolute -translate-x-1/2"
                  style={{ left: `${pct(p.h)}%`, bottom: 'calc(1.5rem + 18px)' }}
                >
                  <motion.span
                    className="flex origin-bottom flex-col items-center"
                    animate={p.overdue && !reduce ? { rotate: [-5, 5, -5] } : {}}
                    transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                  >
                    <span
                      className={`relative flex items-center gap-1 rounded-[3px] rounded-l-[9px] border-[1.5px] border-[var(--fx-ink)] py-0.5 pl-2.5 pr-1.5 text-[10px] font-black tabular-nums shadow-[1.5px_2px_0_0_var(--fx-ink)] ${p.overdue ? 'bg-[var(--fx-silk)] text-[var(--fx-cream)]' : 'bg-[var(--fx-cream)] text-[var(--fx-ink)]'}`}
                    >
                      <span className="absolute left-1 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full border border-[var(--fx-ink)] bg-[var(--fx-mat)]" />
                      <GarmentIcon kind={garmentKind(p.garment)} />
                      {p.ticketNumber.replace(/^BTC-/, '#')}
                    </span>
                    <span className="w-px bg-[var(--fx-ink)]/70" style={{ height: 10 + lift }} />
                    <span className="relative flex flex-col items-center">
                      <GoldPin className={p.overdue ? 'bg-[var(--fx-silk)]' : ''} />
                      <span className="h-2 w-[2px] bg-[var(--fx-ink)]/80" />
                    </span>
                  </motion.span>
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Thread spool with today's pickup count. */
function Spool({ count }: { count: number }) {
  return (
    <span aria-hidden="true" className="relative flex h-10 w-8 shrink-0 flex-col items-center">
      <span className="h-1.5 w-8 rounded-[2px] border border-[var(--fx-ink)] bg-[var(--fx-wood-dark)]" />
      <span className="flex w-6 flex-1 items-center justify-center border-x border-[var(--fx-ink)] bg-[repeating-linear-gradient(170deg,var(--fx-silk)_0_2px,color-mix(in_oklab,var(--fx-silk)_70%,white)_2px_3px)] text-[13px] font-black tabular-nums text-[var(--fx-cream)]">
        {count}
      </span>
      <span className="h-1.5 w-8 rounded-[2px] border border-[var(--fx-ink)] bg-[var(--fx-wood-dark)]" />
    </span>
  );
}

/** A cat asleep on folded cloth, for a clear bench. */
function SleepingCat() {
  const reduce = useReducedMotion();
  return (
    <svg aria-hidden="true" viewBox="0 0 120 56" className="h-14 w-[120px] shrink-0 overflow-visible">
      <rect x="4" y="40" width="112" height="12" rx="3" fill="var(--fx-silk)" stroke="var(--fx-ink)" strokeWidth="1.5" />
      <rect x="10" y="34" width="100" height="8" rx="3" fill="var(--fx-gold)" stroke="var(--fx-ink)" strokeWidth="1.5" />
      <motion.g
        animate={reduce ? {} : { scaleY: [1, 1.05, 1] }}
        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
        style={{ originX: '60px', originY: '34px' }}
      >
        <path d="M30 34c0-12 10-20 26-20s24 8 24 20Z" fill="var(--fx-cream)" stroke="var(--fx-ink)" strokeWidth="1.5" />
        <path d="M78 34c4-14 14-14 16-6 1 4-2 6-6 6Z" fill="var(--fx-cream)" stroke="var(--fx-ink)" strokeWidth="1.5" />
        <path d="M82 22l1-5 3 4M90 21l3-4 0 5" fill="var(--fx-cream)" stroke="var(--fx-ink)" strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M84 28q2 1.5 4 0" fill="none" stroke="var(--fx-ink)" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M30 32c-8 0-10-6-4-8" fill="none" stroke="var(--fx-ink)" strokeWidth="1.5" strokeLinecap="round" />
      </motion.g>
      <motion.text
        x="98" y="12" fontSize="10" fontWeight="900" fill="var(--fx-mat-ink)"
        animate={reduce ? {} : { opacity: [0, 1, 0], y: [14, 6, 0] }}
        transition={{ duration: 2.6, repeat: Infinity }}
      >z</motion.text>
    </svg>
  );
}

/** Lilac voice-note bubble with a moving sound wave. */
export function VoiceNoteBubble({ label, text, time }: { label: string; text: string; time: string }) {
  return (
    <div className="mt-3 inline-flex max-w-full items-center gap-3 rounded-[14px] rounded-bl-[4px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] px-3.5 py-2 text-[var(--fx-lilac-ink)] fx-editorial-shadow-xs">
      <span aria-hidden="true" className="flex h-5 shrink-0 items-center gap-[3px]">
        {[0, 1, 2, 3, 4].map((i) => (
          <motion.span
            key={i}
            className="w-[3px] rounded-full bg-[var(--fx-silk)]"
            animate={{ height: [6, 18, 9, 14, 6] }}
            transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.12, ease: 'easeInOut' }}
            style={{ height: 8 }}
          />
        ))}
      </span>
      <p className="min-w-0 text-[13px] leading-snug">
        <span className="font-black">{label}:</span> <span className="font-semibold">{text}</span>
        <span className="ml-1.5 text-[11px] font-semibold tabular-nums opacity-75">· {time}</span>
      </p>
    </div>
  );
}

/** Left-edge thread colour for a ticket's pickup deadline. */
export function deadlineThreadClass(meta: { isOverdue: boolean; isDueToday: boolean }, pickupIso: string, now: Date): string {
  const soon = !!pickupIso && new Date(pickupIso).getTime() - now.getTime() <= 2 * 3600_000 && new Date(pickupIso).getTime() > now.getTime();
  const colour = meta.isOverdue ? 'bg-[var(--fx-silk)]' : meta.isDueToday ? 'bg-[var(--fx-gold)]' : 'bg-[var(--fx-ink)]/15';
  return `${colour} ${soon && meta.isDueToday ? 'animate-pulse' : ''}`;
}
