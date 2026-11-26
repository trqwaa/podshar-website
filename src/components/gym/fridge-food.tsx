import type { FridgeGroup } from '@/lib/gym/foods';
import { RUST } from './basement-colors';

/*
 * Еда холодильника — одни рисунки на подвал и на дверь «питание» внизу других
 * страниц зала. Без хуков: дверь рисуется на сервере, подвал — в браузере.
 */

/** Где у иконки еды низ: еда стоит на табурете, а не висит над ним. */
export const FOOD_BOTTOM: Record<FridgeGroup, number> = {
  burger: 9,
  fries: 8,
  soda: 8,
  pizza: 6,
  doner: 8,
  chicken: 6.6,
  rice: 9,
  shaker: 8,
  eggs: 6.6,
  veg: 7,
  fruit: 6.4,
  sweets: 6,
  dairy: 8,
  fish: 6,
  bread: 6,
  nuts: 6,
  water: 8,
  juice: 8,
  coffee: 7,
  beer: 8,
  energy: 8,
  banana: 5,
  chocomilk: 8,
  cookies: 6,
  croissant: 5,
  tea: 7,
  redbull: 8,
  monster: 8,
  protein: 8,
  skyr: 7
};

/** То, что съедено сегодня, — у холодильника и на его полках. */
export function FoodIcon({ kind, x, y }: { kind: FridgeGroup; x: number; y: number }) {
  const g = (children: React.ReactNode) => <g transform={`translate(${x} ${y})`}>{children}</g>;
  const bun = 'color-mix(in oklab, rgb(var(--amber)) 45%, rgb(var(--surface)))';
  switch (kind) {
    case 'burger':
      return g(
        <>
          <path d="M-11-4C-11-14 11-14 11-4Z" style={{ fill: bun }} className="stroke-ink/50" strokeWidth={1} />
          <rect x={-12} y={-4} width={24} height={3} className="fill-win/70" />
          <rect x={-11.5} y={-1} width={23} height={4.4} rx={2} style={{ fill: RUST }} />
          <rect x={-12} y={3.4} width={24} height={2} className="fill-halo" />
          <path d="M-11 5.4H11C11 10 -11 10 -11 5.4Z" style={{ fill: bun }} className="stroke-ink/50" strokeWidth={1} />
        </>
      );
    case 'fries':
      return g(
        <>
          {[-6, -3, 0, 3, 6].map((dx) => (
            <rect key={dx} x={dx - 1.2} y={-16 + Math.abs(dx) * 0.6} width={2.4} height={12} className="fill-halo stroke-amber/60" strokeWidth={0.5} />
          ))}
          <path d="M-9-6H9L7 8H-7Z" className="fill-loss" />
        </>
      );
    case 'soda':
      return g(
        <>
          <rect x={-5.5} y={-14} width={11} height={22} rx={2.4} className="fill-loss stroke-ink/50" strokeWidth={1} />
          <rect x={-5.5} y={-6} width={11} height={5} className="fill-surface/70" />
        </>
      );
    case 'pizza':
      return g(
        <>
          <path d="M-12 6L12 6L0-12Z" style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 60%, rgb(var(--surface)))' }} className="stroke-ink/50" strokeWidth={1} />
          <circle cx={-3} cy={1} r={1.8} className="fill-loss/80" />
          <circle cx={3} cy={2.4} r={1.8} className="fill-loss/80" />
          <circle cx={0} cy={-4} r={1.6} className="fill-loss/80" />
        </>
      );
    case 'doner':
      return g(
        <>
          <path d="M-7-12C-3-14 3-14 7-12L5 8H-5Z" style={{ fill: bun }} className="stroke-ink/50" strokeWidth={1} />
          <path d="M-5-10H5V-2H-5Z" style={{ fill: RUST }} />
          <path d="M-5-4H5" className="stroke-win" strokeWidth={2} />
        </>
      );
    case 'chicken':
      return g(
        <>
          <path d="M-10 0C-10-8 0-11 6-7C11-4 11 4 5 6C-1 8-10 6-10 0Z" style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 35%, rgb(var(--surface)))' }} className="stroke-ink/50" strokeWidth={1} />
          <path d="M-4-4Q0-6 4-3" fill="none" className="stroke-amber/50" strokeWidth={1} />
        </>
      );
    case 'rice':
      return g(
        <>
          <path d="M-12-2H12C12 6 6 9 0 9C-6 9-12 6-12-2Z" className="fill-sunk stroke-ink/50" strokeWidth={1} />
          <path d="M-10-2C-8-9 8-9 10-2Z" className="fill-surface stroke-ink/30" strokeWidth={0.8} />
        </>
      );
    case 'shaker':
      return g(
        <>
          <rect x={-6} y={-12} width={12} height={20} rx={2} className="fill-note-mint stroke-ink/50" strokeWidth={1} />
          <rect x={-6.5} y={-16} width={13} height={5} rx={1.5} className="fill-ink" />
        </>
      );
    case 'eggs':
      return g(
        <>
          <ellipse cx={-5} cy={0} rx={4.4} ry={5.6} className="fill-surface stroke-ink/40" strokeWidth={1} />
          <ellipse cx={4} cy={1} rx={4.4} ry={5.6} className="fill-surface stroke-ink/40" strokeWidth={1} />
        </>
      );
    case 'veg':
      return g(
        <>
          <circle cx={-4} cy={-4} r={5} className="fill-win" />
          <circle cx={3} cy={-6} r={4.4} className="fill-win/80" />
          <rect x={-1.5} y={-2} width={3} height={9} className="fill-win/60" />
        </>
      );
    case 'fruit':
      return g(
        <>
          <path d="M-10 2C-6 8 6 8 10-4C6 2-4 4-10 2Z" className="fill-halo stroke-amber/70" strokeWidth={1} />
          <circle cx={4} cy={-6} r={4.6} className="fill-loss/80" />
        </>
      );
    case 'sweets':
      return g(
        <>
          <path d="M-8-4H8V6H-8Z" style={{ fill: RUST }} />
          <path d="M-8-4L-11-7M-8 6L-11 9M8-4L11-7M8 6L11 9" className="stroke-ink/50" strokeWidth={1.2} />
        </>
      );
    case 'dairy':
      return g(
        <>
          <path d="M-6-8L-3-14H3L6-8V8H-6Z" className="fill-surface stroke-ink/50" strokeWidth={1} />
          <rect x={-6} y={-4} width={12} height={5} className="fill-accent/60" />
        </>
      );
    case 'bread':
      return g(
        <>
          <path d="M-12 6V-2C-12-9-6-11 0-11C6-11 12-9 12-2V6Z" style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 50%, rgb(var(--surface)))' }} className="stroke-ink/50" strokeWidth={1} />
          <path d="M-6-7L-3-3M0-8L3-4M6-7L9-3" className="stroke-ink/30" strokeWidth={1} />
        </>
      );
    case 'nuts':
      return g(
        <>
          <path d="M-9-6H9V6H-9Z" className="fill-sunk stroke-ink/50" strokeWidth={1} />
          {[-5, 0, 5].map((dx) => (
            <ellipse key={dx} cx={dx} cy={-7} rx={2.6} ry={2} style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 55%, rgb(var(--surface)))' }} className="stroke-ink/40" strokeWidth={0.6} />
          ))}
        </>
      );
    case 'water':
      return g(
        <>
          <path d="M-4-12H4V-9C6-7 6-5 6-3V8H-6V-3C-6-5-6-7-4-9Z" className="fill-water/80 stroke-ink/50" strokeWidth={1} />
          <rect x={-3} y={-15} width={6} height={3} rx={1} className="fill-accent/70" />
          <rect x={-6} y={-1} width={12} height={4} className="fill-surface/70" />
        </>
      );
    case 'juice':
      return g(
        <>
          <path d="M-6-8L-3-14H3L6-8V8H-6Z" className="fill-note-peach stroke-ink/50" strokeWidth={1} />
          <circle cx={0} cy={0} r={3.2} className="fill-amber/70" />
        </>
      );
    case 'coffee':
      return g(
        <>
          <path d="M-7-6H6V4C6 7 4 8 0 8C-4 8-7 7-7 4Z" className="fill-surface stroke-ink/50" strokeWidth={1} />
          <path d="M6-3C10-3 10 3 6 3" fill="none" className="stroke-ink/50" strokeWidth={1.4} />
          <rect x={-6} y={-5} width={11} height={3} style={{ fill: RUST }} />
        </>
      );
    case 'beer':
      return g(
        <>
          <path d="M-4-14H4V-10C6-8 6-6 6-4V8H-6V-4C-6-6-6-8-4-10Z" className="fill-win/60 stroke-ink/50" strokeWidth={1} />
          <rect x={-6} y={-2} width={12} height={5} className="fill-halo/90" />
        </>
      );
    case 'energy':
      return g(
        <>
          <rect x={-5} y={-14} width={10} height={22} rx={2} className="fill-deep stroke-ink/50" strokeWidth={1} />
          <path d="M1-10L-3-2H1L-1 4L4-5H0Z" className="fill-win" />
        </>
      );
    case 'banana':
      return g(
        <>
          <path d="M-12-2C-6 7 7 7 12-6C7 1-5 2-12-2Z" className="fill-halo stroke-amber/80" strokeWidth={1.2} />
          <path d="M11-6L13-9" className="stroke-ink/60" strokeWidth={1.6} strokeLinecap="round" />
          <path d="M-12-2L-13 0" className="stroke-ink/50" strokeWidth={1.4} strokeLinecap="round" />
        </>
      );
    case 'chocomilk':
      return g(
        <>
          <path d="M-6-8L-3-14H3L6-8V8H-6Z" style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 55%, rgb(var(--ink)))' }} className="stroke-ink/50" strokeWidth={1} />
          <rect x={-6} y={-5} width={12} height={6} className="fill-surface/85" />
          <path d="M3-14V-18" className="stroke-loss/80" strokeWidth={1.6} strokeLinecap="round" />
        </>
      );
    case 'cookies':
      return g(
        <>
          {[0, -5, -10].map((dy) => (
            <g key={dy}>
              <ellipse cx={0} cy={dy + 4} rx={8} ry={2.6} className="fill-ink/85" />
              <rect x={-7} y={dy + 1.6} width={14} height={1.4} className="fill-surface" />
              <ellipse cx={0} cy={dy + 1} rx={8} ry={2.6} className="fill-ink/80 stroke-surface/30" strokeWidth={0.5} />
            </g>
          ))}
        </>
      );
    case 'croissant':
      return g(
        <>
          <path d="M-14 3C-12-7 12-7 14 3C11 1 9 1 7 2C5-2 2-3 0-3C-2-3-5-2-7 2C-9 1-11 1-14 3Z" style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 55%, rgb(var(--surface)))' }} className="stroke-ink/50" strokeWidth={1} />
          <path d="M-7 2C-6-2-5-4-4-5M0-3V-7M7 2C6-2 5-4 4-5" fill="none" style={{ stroke: 'color-mix(in oklab, rgb(var(--amber)) 50%, rgb(var(--ink)))' }} strokeWidth={1.1} />
        </>
      );
    case 'tea':
      return g(
        <>
          <path d="M-7-5H6V4C6 7 4 8 0 8C-4 8-7 7-7 4Z" className="fill-surface stroke-ink/50" strokeWidth={1} />
          <path d="M6-2C10-2 10 3 6 3" fill="none" className="stroke-ink/50" strokeWidth={1.4} />
          <rect x={-6} y={-4} width={11} height={2.5} className="fill-amber/60" />
          <path d="M-2-4V-12" className="stroke-ink/50" strokeWidth={0.8} />
          <rect x={-4.5} y={-16} width={5} height={4} className="fill-win/80" />
        </>
      );
    case 'redbull':
      return g(
        <>
          <rect x={-4} y={-15} width={8} height={23} rx={1.6} className="fill-water stroke-ink/50" strokeWidth={1} />
          <rect x={-4} y={-15} width={8} height={11} rx={1.6} className="fill-deep/80" />
          <circle cx={0} cy={0} r={2.4} className="fill-halo" />
          <path d="M-3 4L0 1L3 4" fill="none" className="stroke-loss" strokeWidth={1.2} />
        </>
      );
    case 'monster':
      return g(
        <>
          <rect x={-5} y={-14} width={10} height={22} rx={2} className="fill-ink stroke-ink/50" strokeWidth={1} />
          <path d="M-3-9L-2 3M0-10L0 3M3-9L2 3" className="stroke-win" strokeWidth={1.4} strokeLinecap="round" />
        </>
      );
    case 'protein':
      return g(
        <>
          <path d="M-3-14H3V-11C5-9 5-7 5-5V8H-5V-5C-5-7-5-9-3-11Z" className="fill-surface stroke-ink/50" strokeWidth={1} />
          <rect x={-3.5} y={-16} width={7} height={3} rx={1} className="fill-ink/80" />
          <rect x={-5} y={-3} width={10} height={6} className="fill-note-sky" />
        </>
      );
    case 'skyr':
      return g(
        <>
          <path d="M-8-5H8L6 7H-6Z" className="fill-surface stroke-ink/50" strokeWidth={1} />
          <rect x={-8.6} y={-7} width={17.2} height={2.6} rx={1} className="fill-note-sky stroke-ink/40" strokeWidth={0.6} />
          <rect x={-5} y={-1} width={10} height={3} className="fill-water" />
        </>
      );
    case 'fish':
      return g(<path d="M-12 0C-6-8 6-8 10 0C6 8-6 8-12 0ZM10 0L15-5V5Z" className="fill-water stroke-ink/50" strokeWidth={1} />);
  }
}

/**
 * Что всегда стоит в холодильнике подвала, кроме съеденного сегодня: вода,
 * соки, молочка, хлеб — чтобы он не стоял полупустым. Съеденное идёт первым,
 * запас добивает полки и не повторяет то, что уже стоит.
 */
const PANTRY: FridgeGroup[] = ['water', 'juice', 'dairy', 'eggs', 'veg', 'fruit', 'bread', 'coffee', 'beer', 'nuts', 'fish', 'energy'];

export function stocked(eaten: FridgeGroup[], slots: number): FridgeGroup[] {
  const out = eaten.slice(0, slots);
  for (const kind of PANTRY) {
    if (out.length >= slots) break;
    if (!out.includes(kind)) out.push(kind);
  }
  return out;
}
