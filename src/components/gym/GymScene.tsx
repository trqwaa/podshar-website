'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useTranslations } from 'next-intl';

import { Link } from '@/i18n/routing';
import type { Showcase } from '@/lib/gym/exercises';
import type { FridgeGroup } from '@/lib/gym/foods';
import { FOOD_BOTTOM, FoodIcon, stocked } from './fridge-food';
import { PLATE_H, platesFor } from './plates';
import { fitDone, roughly } from './board-fit';
import type { Mood } from '@/lib/sun';
import type { Condition } from '@/lib/weather';
import { CHROME, INK, IRON, IRON_EDGE, RUST, SOVIET, STEEL, WALL, WOOD } from './basement-colors';
import { PugRig } from './PugRig';

/**
 * Подвальная качалка — вход в зал.
 *
 * Старый подвал, где тренировались легенды: бетонные блоки, трубы под
 * потолком, ржавая стойка, лямки на крюке, мел в миске, блины на стойке,
 * гантельный ряд, кроссовер у стены и зал славы — мопсы-легенды в рамках.
 *
 * Тот же подход, что у пульта-айсберга: сцена рисуется SVG, свет и небо — по
 * настоящему закату над Цюрихом (`lib/sun.ts`, настроение считает сервер, так
 * что первый HTML уже нужного цвета), а погода в окне — настоящая цюрихская и
 * приходит после отрисовки (`/api/gym/sky`): тучи, дождь, снег, туман, гроза.
 * С двух до четырёх ночи в окне кровавая луна, как над айсбергом: небо
 * красное, у луны зарево, на стене у окна и на полу — красный свет от неё.
 * Объём — заливками: блоки бетона разной светлоты, пол в перспективе, конус
 * света от лампочки, зерно поверх, — теней нет, как везде на сайте.
 *
 * Мопс в центре делает упражнение дня по плану смотрящего: жмёт 200, тянет 100
 * к поясу или приседает. День без тренировки — сидит на скамье в капюшоне.
 * Его фраза печатается по буквам прямо на стене, а не висит пузырём поверх
 * картины; ткнёшь в мопса — огрызнётся новой.
 *
 * Разделы — предметы подвала: стойка — тренировка, доска — план, холодильник
 * — питание, матрас — сон. Ссылка — весь предмет; надпись вдоль него
 * полупрозрачная и проявляется и растёт при наведении, чтобы не портить
 * картину. На доске мелом — кружки с буквами: кто из троих в какой день
 * качается. Предметы отзываются: штанга приподнимается, мел пылит,
 * холодильник открывается, над подушкой всплывают «z». Остальное — для души:
 * лампочку можно раскачать, магнитофон включить, портреты качнуть, за окном
 * пройдёт кот.
 *
 * На телефоне подвал не сжимается в полоску и не листается вбок: та же
 * комната стоит вертикально (`TALL`). Предметы — те же рисунки: каждый
 * нарисован в координатах широкой сцены и переставлен на своё место в
 * высокой (`Place`). Обе сцены лежат в разметке, видна одна — по ширине
 * экрана, CSS, без мигания при загрузке.
 */

export type BoardRow = { day: string; title: string; today: boolean; crew: string[]; done?: string | null };
/**
 * Следы сегодняшней тренировки — если она записана и закончена: лучший подход
 * на доске, блины на штанге, мел на грифе и по полу, гантели не на месте,
 * медаль за рекорд. Нет тренировки — `null`, и подвал чистый.
 */
export type Trained = { barKg: number | null; sets: number; dumbbell: boolean; kettlebell: boolean; record: string | null };
export type SceneKind = 'workout' | 'plan' | 'food' | 'sleep';
export type SceneLink = { kind: SceneKind; href: React.ComponentProps<typeof Link>['href']; label: string; line: string | null };
export type Legend = 'ronnie' | 'levrone' | 'arnold' | 'dorian' | 'vlasov' | 'alekseyev' | 'alexey';
export type LegendWords = { id: Legend; name: string; title: string };
type Sky = { condition: Condition; wind: number | null };
type Look = ReturnType<typeof skyLook>;

/** Лампочка: ночью светит сильнее всего, а под кровавой луной тусклее — иначе красный свет из окна тонет в её пятне. */
const LIGHT: Record<Mood, number> = { day: 0.14, dusk: 0.24, night: 0.42, blood: 0.2 };
/** Луч из окна: днём заметный, на закате тусклый, ночью его нет, а с двух до четырёх он красный — от кровавой луны. */
const BEAM: Record<Mood, number> = { day: 0.14, dusk: 0.08, night: 0, blood: 0.3 };
/** Кровавая луна в окне: между переплётами, чтобы рама её не резала. */
const MOON: [number, number] = [213, 57];
const PLATES: Record<Showcase, number> = { bench: 200, row: 100, squat: 180 };


type Item = 'window' | 'slogan' | 'board' | 'rack' | 'tree' | 'cross' | 'dbs' | 'boombox' | 'fridge' | 'stool' | 'mattress';
type Box = [number, number, number, number];
/** Куда переставлен предмет: точка широкой сцены (x, y) уходит в (dx + s·x, dy + s·y). `null` — предмета нет. */
type Place = { s: number; dx: number; dy: number } | null;

const KEEP: Place = { s: 1, dx: 0, dy: 0 };
/** Предмет так, чтобы его точка `from` в широкой сцене легла в `to`, с масштабом `s`. */
const put = (s: number, from: [number, number], to: [number, number]): Place => ({ s, dx: to[0] - from[0] * s, dy: to[1] - from[1] * s });
const move = (p: Place, x: number, y: number): [number, number] => (p ? [p.dx + p.s * x, p.dy + p.s * y] : [x, y]);
const moveBox = (p: Place, [x, y, w, h]: Box): Box => {
  const [a, b] = move(p, x, y);
  const s = p?.s ?? 1;
  return [a, b, w * s, h * s];
};
const transformOf = (p: Place) =>
  p && (p.s !== 1 || p.dx !== 0 || p.dy !== 0) ? `translate(${p.dx.toFixed(2)} ${p.dy.toFixed(2)})${p.s === 1 ? '' : ` scale(${p.s})`}` : undefined;

/** Предметы-ссылки в координатах широкой сцены: что нажимается, где надпись и по чему она идёт. */
const HITS: Record<SceneKind, { item: Item; box: Box; at: [number, number]; on: 'wall' | 'chalk' | 'light'; start?: boolean }> = {
  workout: { item: 'rack', box: [24, 140, 222, 312], at: [132, 186], on: 'wall' },
  plan: { item: 'board', box: [648, 44, 290, 256], at: [680, 80], on: 'chalk', start: true },
  food: { item: 'fridge', box: [786, 296, 152, 160], at: [862, 330], on: 'light' },
  sleep: { item: 'mattress', box: [26, 452, 280, 72], at: [200, 495], on: 'light' }
};

type Layout = {
  w: number;
  h: number;
  /** Где стена встречается с полом. */
  floor: number;
  /** Лампочка: x провода и высота колбы. */
  lamp: [number, number];
  place: Record<Item, Place>;
  /** Рамки легенд по порядку. */
  hall: { x: number; y: number }[];
  /** Масштаб рамок: на телефоне крупнее — иначе имён на табличках не прочесть. */
  hallScale: number;
  /** Мопс, фраза (x, y, ширина), тычок — в единицах своей сцены. */
  pug: Box;
  phrase: [number, number, number];
  poke: Box;
  /** Шрифты в `cqw` — долях ширины сцены: на телефоне доли крупнее, пиксели те же. */
  size: { label: Record<SceneKind, number>; phrase: number; tip: number };
  beam: string;
  light: { cx: number; cy: number; r: number; sy: number };
  vents: number[];
  valve: number;
  drip: number | null;
  cracks: string[];
  clock: [number, number] | null;
};

const WIDE: Layout = {
  w: 960,
  h: 540,
  floor: 448,
  lamp: [470, 78],
  place: { window: KEEP, slogan: KEEP, board: KEEP, rack: KEEP, tree: KEEP, cross: KEEP, dbs: KEEP, boombox: KEEP, fridge: KEEP, stool: KEEP, mattress: KEEP },
  hall: [266, 316, 366, 416, 506, 556, 606].map((x) => ({ x, y: 30 })),
  hallScale: 1,
  pug: [256, 73, 405, 380],
  phrase: [259, 103, 394],
  poke: [365, 184, 211, 259],
  size: { label: { workout: 2.6, plan: 2.3, food: 1.95, sleep: 2.6 }, phrase: 2.05, tip: 1.5 },
  beam: 'M80 100L240 100L560 470L230 470Z',
  light: { cx: 470, cy: 110, r: 520, sy: 0.8 },
  vents: [90, 330, 600, 860],
  valve: 550,
  drip: 712,
  cracks: ['M300 168L310 186L305 200L316 222L312 236M310 186L322 192', 'M938 150L928 170L933 188L924 206M928 170L918 174'],
  clock: null
};

/**
 * Телефон: та же комната стоя. Под потолком окно, по бокам от него две пары
 * легенд, под внутренними — Левроун, Ронни и тренер Алексей: галерея зеркальная, а
 * чемпион в середине, и лампочка висит над ним, как подсветка над картиной.
 * Ниже фраза мопса и сам мопс крупно посередине. Слева доска на уровне глаз и
 * холодильник, справа часы, лозунг и стойка; на полу спереди гантели,
 * магнитофон, табурет с едой и матрас. Стойке с блинами места нет — блины
 * висят на штанге.
 */
const TALL: Layout = {
  w: 540,
  h: 840,
  floor: 680,
  lamp: [270, 138],
  place: {
    window: put(1, [66, 26], [176, 28]),
    slogan: put(0.85, [130, 134], [462, 446]),
    board: put(0.77, [652, 50], [14, 352]),
    rack: put(0.72, [236, 452], [536, 684]),
    tree: null,
    // Перекладина — вровень с низом последней строки доски: рама заходит на
    // полочку с мелом и угол доски, а план над ней читается целиком.
    cross: put(0.515, [296, 446], [175.2, 680]),
    dbs: put(0.8, [596, 450], [300, 778]),
    boombox: put(1, [330, 456], [306, 812]),
    fridge: put(0.82, [792, 452], [6, 684]),
    stool: put(1, [744, 448], [64, 750]),
    mattress: put(0.95, [34, 516], [14, 823])
  },
  // В порядке `LEGENDS`: Ронни, Левроун, Арнольд, Дориан, Власов, Алексеев, тренер Алексей.
  // Рамка в 1.5 шириной 60 и центром в x + 30 — пары зеркальны относительно 270.
  hall: [
    { x: 240, y: 168 },
    { x: 100, y: 168 },
    { x: 16, y: 38 },
    { x: 100, y: 38 },
    { x: 380, y: 38 },
    { x: 464, y: 38 },
    { x: 380, y: 168 }
  ],
  hallScale: 1.5,
  pug: [86, 339.6, 368, 345],
  phrase: [30, 288, 480],
  poke: [170, 400, 200, 250],
  size: { label: { workout: 3.4, plan: 3.4, food: 2.8, sleep: 4.2 }, phrase: 4.3, tip: 3 },
  beam: 'M190 110L350 110L470 690L260 690Z',
  light: { cx: 270, cy: 260, r: 600, sy: 1.15 },
  vents: [60, 300, 470],
  valve: 400,
  drip: null,
  cracks: ['M510 352L500 372L506 388L497 408M500 372L490 376'],
  clock: [478, 372]
};

/** Бетонные блоки: каждый чуть светлее или темнее соседа — стена, а не обои. Детерминированно: одна стена на сервере и в браузере. */
function blocksOf(w: number, floor: number) {
  const rows = Math.ceil((floor + 12) / 46);
  const cols = Math.ceil(w / 120) + 1;
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => ({
      x: col * 120 - (row % 2 ? 60 : 0),
      y: row * 46 - 12,
      k: (((row * 37 + col * 61 + row * col * 11) % 9) - 4) / 4
    }))
  ).flat();
}

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(2)}%`;


/** Капли дождя в окне: одна раскладка на все грозы, дважды по высоте окна — для бесшовного цикла. */
const DROPS = Array.from({ length: 34 }, (_, i) => ({ x: 70 + ((i * 53) % 182), y: 30 + ((i * 29) % 66) }));
const FLAKES = Array.from({ length: 22 }, (_, i) => ({ x: 72 + ((i * 47) % 178), y: 30 + ((i * 31) % 66), r: 1 + (i % 3) * 0.4 }));

/** Погода в окне: девять состояний неба сводятся к пелене, осадкам, туману и грозе. */
function skyLook(sky: Sky | null) {
  const wind = Math.min(1, Math.max(0, (sky?.wind ?? 8) / 45));
  const look = (overcast: number, fall: 'none' | 'drizzle' | 'rain' | 'pour' | 'snow' = 'none', fog = false, storm = false) => ({ overcast, fall, fog, storm, wind });
  switch (sky?.condition) {
    case 'partly':
      return look(0.3);
    case 'cloudy':
      return look(0.75);
    case 'fog':
      return look(0.55, 'none', true);
    case 'drizzle':
      return look(0.7, 'drizzle');
    case 'rain':
      return look(0.8, 'rain');
    case 'showers':
      return look(0.75, 'pour');
    case 'snow':
      return look(0.7, 'snow');
    case 'thunder':
      return look(0.9, 'pour', false, true);
    default:
      return look(0);
  }
}

/** Мех легенд: Ронни и Левроун — чёрные мопсы, остальные — палевые. */
const FUR: Partial<Record<Legend, string>> = {
  ronnie: 'color-mix(in oklab, rgb(var(--pug-mask)) 86%, rgb(var(--pug)))',
  levrone: 'color-mix(in oklab, rgb(var(--pug-mask)) 74%, rgb(var(--pug)))'
};
const BLACK_MASK = 'color-mix(in oklab, rgb(var(--ink)) 88%, rgb(var(--pug-mask)))';

/**
 * Портрет мопса-легенды: старая фотография в деревянной рамке на гвоздике.
 * У каждого — своя пасхалка: Ронни — чёрный мопс с золотой «1» и «yeah
 * buddy», Левроун — чёрный, с высоким флэттопом девяностых и серебряной «2»,
 * Арнольд — с причёской семидесятых и сигарой, Дориан — «тень» в капюшоне,
 * Власов — в очках и красном трико СССР, Алексеев — в том же трико и самый
 * широкий, тренер Алексей — тот, кто тренировал всех троих из Подшара, по его
 * фотографиям: тёмные волосы торчком, виски коротко, бороды нет, улыбка во
 * весь рот; в жизни ещё и басист, но здесь качок — плечи вширь, белая
 * борцовка и свисток на сине-жёлтом шнурке.
 */
function Portrait({ who, x, y, s, title, name, onPick }: { who: Legend; x: number; y: number; s: number; title: string; name: string; onPick: () => void }) {
  const skin = FUR[who] ?? 'rgb(var(--pug))';
  const black = who === 'ronnie' || who === 'levrone';
  const mask = black ? BLACK_MASK : 'rgb(var(--pug-mask))';
  const wide = who === 'alekseyev' ? 1.12 : who === 'alexey' ? 1.08 : 1;
  const lines = name.length > 10 && name.includes(' ') ? [name.slice(0, name.lastIndexOf(' ')), name.slice(name.lastIndexOf(' ') + 1)] : [name];
  return (
    <g transform={`translate(${x} ${y})${s === 1 ? '' : ` scale(${s})`}`} className="gs-frame cursor-pointer" onClick={onPick}>
      <title>{title}</title>
      <g className="gs-tilt">
        {/* Гвоздь и бечёвка. */}
        <path d="M20-8L4-2M20-8L36-2" className="stroke-ink/40" strokeWidth={0.8} />
        <circle cx={20} cy={-8} r={1.5} className="fill-ink/70" />
        <rect x={-3} y={-3} width={46} height={56} rx={2} style={{ fill: WOOD }} />
        <rect x={-1.6} y={-1.6} width={43.2} height={1.4} className="fill-surface/15" />
        <rect x={0} y={0} width={40} height={50} style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 22%, rgb(var(--surface)))' }} />
        {/* Плечи качка; у Алексеева шире всех. */}
        <path transform={`translate(20 0) scale(${wide} 1) translate(-20 0)`} d="M1 50C2 41 8 37 14 36C16 34 18 33 20 33C22 33 24 34 26 36C32 37 38 41 39 50Z" style={{ fill: skin }} />
        {who === 'alexey' ? (
          <>
            {/* Дельты и трапеции качка, поверх — белая борцовка с узкими лямками. */}
            <path d="M8 50C9 45 11 42 14 41M32 50C31 45 29 42 26 41M14 37.4Q20 35.4 26 37.4" fill="none" style={{ stroke: 'rgb(var(--pug-mask))' }} strokeOpacity={0.35} strokeWidth={0.8} />
            <path d="M11 50C11.6 46 13 43.4 15.2 42L16.6 41.4C17.2 44.2 18.5 46 20 46C21.5 46 22.8 44.2 23.4 41.4L24.8 42C27 43.4 28.4 46 29 50Z" className="fill-surface stroke-ink/30" strokeWidth={0.6} />
          </>
        ) : null}
        {who === 'vlasov' || who === 'alekseyev' ? (
          <>
            {/* Красное трико сборной: лямки и грудь, буквы белым. */}
            <path d={who === 'alekseyev' ? 'M5 50C6 44 9 41 12 40L15 39C16 43 18 45 20 45C22 45 24 43 25 39L28 40C31 41 34 44 35 50Z' : 'M7 50C8 45 10 42 13 41L15 40C16 43 18 45 20 45C22 45 24 43 25 40L27 41C30 42 32 45 33 50Z'} style={{ fill: SOVIET }} />
            <text x={20} y={49} textAnchor="middle" className="fill-surface" style={{ font: '800 3.6px var(--font-sans), sans-serif' }}>
              СССР
            </text>
          </>
        ) : null}
        {who === 'dorian' ? (
          <>
            {/* «Тень»: худи с капюшоном вокруг головы. */}
            <path d="M2 50C3 41 9 37 14 36L20 38L26 36C31 37 37 41 38 50Z" style={{ fill: STEEL }} />
            <path d="M6 36C4 18 10 7 20 7C30 7 36 18 34 36C30 30 28 24 20 24C12 24 10 30 6 36Z" style={{ fill: 'color-mix(in oklab, rgb(var(--ink)) 55%, rgb(var(--sunk)))' }} />
          </>
        ) : null}
        <ellipse cx={20} cy={22} rx={12 * (who === 'alekseyev' ? 1.06 : 1)} ry={10.6} style={{ fill: skin }} />
        {/* Причёски — до ушей: уши ложатся поверх. */}
        {who === 'levrone' ? (
          <>
            <rect x={10} y={4.5} width={20} height={9} rx={1.6} className="fill-ink" />
            <path d="M10.5 8H29.5" className="stroke-surface/15" strokeWidth={0.7} />
          </>
        ) : null}
        {who === 'arnold' ? <path d="M8 19C7 10 13 5.5 21 5.5C28 5.5 33 9.5 32.5 16C30 12.5 26 11.5 22 12.5C17 10.5 12 13 8 19Z" style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 45%, rgb(var(--ink)))' }} /> : null}
        {who === 'vlasov' || who === 'alekseyev' ? <path d="M9 16C10 10 15 8.2 20 8.2C25 8.2 30 10 31 16C27 13 13 13 9 16Z" className="fill-ink/85" /> : null}
        {who === 'alexey' ? (
          <>
            {/* Верх торчком на геле, виски коротко — как на его фотографиях. */}
            <path
              d="M10.5 14.5C10.5 10 12.5 7.6 15 6.6L15.6 3.4L17.8 5.6L19.6 1.8L21.6 5.2L24 2.6L25 6.2L27.6 5L27.4 8.4C29.6 9.8 30.6 12 30 14.6C27.6 11.4 23.8 10.6 20.4 11.2C16.8 10.4 13 12 10.5 14.5Z"
              style={{ fill: 'color-mix(in oklab, rgb(var(--ink)) 88%, rgb(var(--amber)))' }}
            />
            <path d="M18.2 6.2L19.8 3.4M22.4 6.6L24.2 4" className="stroke-surface/25" strokeWidth={0.6} strokeLinecap="round" />
          </>
        ) : null}
        {who === 'ronnie' ? <ellipse cx={17} cy={14.5} rx={4} ry={1.8} className="fill-surface/25" /> : null}
        {who === 'dorian' ? null : (
          <>
            {/* Уши-«пуговки» падают вперёд. */}
            <path d="M10 14C7 13 5 16 6 21C8 21 10 19 12 16Z" style={{ fill: mask }} />
            <path d="M30 14C33 13 35 16 34 21C32 21 30 19 28 16Z" style={{ fill: mask }} />
          </>
        )}
        <path d="M15 15Q20 12.6 25 15" fill="none" style={{ stroke: black ? 'rgb(var(--surface))' : mask }} strokeWidth={0.9} strokeOpacity={black ? 0.18 : 0.6} />
        <path d="M11.6 21.6C11.6 17.8 28.4 17.8 28.4 21.6C28.4 29.6 24.4 32.6 20 32.6C15.6 32.6 11.6 29.6 11.6 21.6Z" style={{ fill: mask }} />
        {black ? (
          <>
            <circle cx={15.8} cy={21} r={2.9} className="fill-surface/80" />
            <circle cx={24.2} cy={21} r={2.9} className="fill-surface/80" />
          </>
        ) : null}
        <circle cx={15.8} cy={21} r={2.4} className="fill-ink" />
        <circle cx={24.2} cy={21} r={2.4} className="fill-ink" />
        <circle cx={16.4} cy={20.3} r={0.7} className="fill-surface" />
        <circle cx={24.8} cy={20.3} r={0.7} className="fill-surface" />
        {who === 'dorian' ? <path d="M12.6 17.6L18 19.2M27.4 17.6L22 19.2" className="stroke-ink" strokeWidth={1.1} strokeLinecap="round" /> : null}
        {who === 'vlasov' ? (
          <path d="M12.2 21a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0-7.2 0M20.6 21a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0-7.2 0M19.4 20.6H20.6M12.2 20.4L9.6 19M27.8 20.4L30.4 19" fill="none" className="stroke-surface" strokeWidth={0.9} />
        ) : null}
        <path d="M16 24.6Q20 22.8 24 24.6" fill="none" style={{ stroke: black ? 'rgb(var(--surface))' : skin }} strokeWidth={0.8} strokeOpacity={black ? 0.25 : 0.6} />
        <ellipse cx={20} cy={26} rx={2.2} ry={1.4} className="fill-ink" />
        {who === 'ronnie' ? (
          <>
            {/* «Yeah buddy!» — рот открыт, на груди золото с единицей. */}
            <ellipse cx={20} cy={29.8} rx={2.4} ry={1.8} className="fill-loss/70" />
            <path d="M16 36L20 42L24 36" fill="none" className="stroke-halo" strokeWidth={1.1} />
            <circle cx={20} cy={44.4} r={3.6} className="fill-halo stroke-amber" strokeWidth={0.8} />
            <text x={20} y={46} textAnchor="middle" className="fill-amber" style={{ font: '800 4.6px var(--font-sans), sans-serif' }}>
              1
            </text>
          </>
        ) : null}
        {who === 'levrone' ? (
          <>
            <path d="M16 36L20 42L24 36" fill="none" className="stroke-accent" strokeWidth={1.1} />
            <circle cx={20} cy={44.4} r={3.6} className="fill-sunk stroke-ink/40" strokeWidth={0.8} />
            <text x={20} y={46} textAnchor="middle" className="fill-ink/70" style={{ font: '800 4.6px var(--font-sans), sans-serif' }}>
              2
            </text>
          </>
        ) : null}
        {who === 'alexey' ? (
          <>
            {/* Улыбка во весь рот, как на фото с басом: рот открыт, зубы видно. */}
            <path d="M15.6 28.4Q20 30.2 24.4 28.4Q23.6 33.2 20 33.4Q16.4 33.2 15.6 28.4Z" className="fill-loss/75" />
            <path d="M16.2 28.8Q20 30.4 23.8 28.8L23.5 30Q20 31.4 16.5 30Z" className="fill-surface" />
            {/* Свисток на шнурке — синем и жёлтом. */}
            <path d="M14.5 35.5Q16 41 19 43" fill="none" style={{ stroke: 'color-mix(in oklab, rgb(var(--accent)) 80%, rgb(var(--ink)))' }} strokeWidth={1.3} />
            <path d="M25.5 35.5Q24 41 21 43" fill="none" style={{ stroke: 'color-mix(in oklab, rgb(var(--note-yellow)) 40%, rgb(var(--halo)))' }} strokeWidth={1.3} />
            <rect x={17} y={42.4} width={6.4} height={3.8} rx={1.9} style={{ fill: CHROME }} className="stroke-ink/60" strokeWidth={0.6} />
            <rect x={22.6} y={43.1} width={3} height={1.9} rx={0.5} style={{ fill: CHROME }} />
          </>
        ) : null}
        {who === 'arnold' ? (
          <>
            <path d="M17.5 29.4Q20 31 22.5 29.4" fill="none" className="stroke-surface/50" strokeWidth={0.7} />
            <rect x={22} y={27.5} width={9} height={2.4} rx={1} style={{ fill: RUST }} />
            <rect x={30} y={27.6} width={1.4} height={2.2} className="fill-loss/80" />
            <path d="M32 26Q34 22 31 19Q34 17 32 13" fill="none" className="stroke-ink/30" strokeWidth={0.9} />
          </>
        ) : null}
        {who === 'alekseyev' ? <path d="M15 30.6Q20 32.6 25 30.6" fill="none" className="stroke-surface/40" strokeWidth={0.7} /> : null}
        {/* Стекло: блик по диагонали. */}
        <path d="M0 0H14L0 18Z" className="fill-surface/10" />
        {/* Табличка шире рамки: имя должно читаться, а не угадываться. На
            телефоне рамки крупнее, и буквы на табличке — тоже. Длинное имя из
            двух слов — в две строки: «тренер алексей» в одну не влезал. */}
        <rect
          x={s > 1 ? -7 : -2}
          y={55}
          width={s > 1 ? 54 : 44}
          height={(s > 1 ? 13 : 10.5) + (lines.length - 1) * (s > 1 ? 10.4 : 8.2)}
          rx={1.5}
          style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 40%, rgb(var(--surface)))' }}
        />
        <text textAnchor="middle" className="fill-ink" style={{ font: `700 ${s > 1 ? 9.6 : 7.6}px var(--font-sans), sans-serif` }}>
          {lines.map((line, i) => (
            <tspan key={line} x={20} y={(s > 1 ? 64.6 : 62.8) + i * (s > 1 ? 10.4 : 8.2)}>
              {line}
            </tspan>
          ))}
        </text>
      </g>
    </g>
  );
}


/**
 * Фраза мопса печатается по буквам, и курсор идёт за последней буквой, а не
 * ждёт в конце строки: буквы дописываются прямо в DOM, мимо React, — как кадры
 * мопса. На запятых и точках мопс задумывается. Без движения — сразу целиком.
 */
function Typed({ text, delay, still }: { text: string; delay: number; still: boolean }) {
  const out = useRef<HTMLSpanElement | null>(null);
  const caret = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const el = out.current;
    const cur = caret.current;
    if (!el || !cur) return;
    if (still) {
      el.textContent = text;
      cur.hidden = true;
      return;
    }
    const chars = Array.from(text);
    let n = 0;
    let timer = 0;
    el.textContent = '';
    cur.hidden = false;
    const step = () => {
      n += 1;
      el.textContent = chars.slice(0, n).join('');
      if (n < chars.length) timer = window.setTimeout(step, /[,.;:!?—]/.test(chars[n - 1]) ? 260 : 34 + (n % 4) * 9);
      else timer = window.setTimeout(() => (cur.hidden = true), 1600);
    };
    timer = window.setTimeout(step, delay * 1000);
    return () => window.clearTimeout(timer);
  }, [text, delay, still]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        <span ref={out} />
        <span ref={caret} className="gs-caret">
          ▍
        </span>
      </span>
    </>
  );
}

/**
 * Подпись портрета: под ним по центру, но не за краем сцены. На телефоне
 * крайние портреты стоят у самого края, и подпись в одну строку по центру
 * вылезала наружу. Ширина — по тексту, не больше почти всей сцены, длинное
 * переносится; центр сдвигается внутрь ровно настолько, чтобы влезло.
 */
function Caption({ text, at, top, size }: { text: string; at: number; top: string; size: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const scene = el?.parentElement;
    if (!el || !scene) return;
    const width = scene.clientWidth;
    const half = el.offsetWidth / 2;
    const edge = width * 0.02;
    el.style.left = `${Math.min(Math.max(at * width, half + edge), width - half - edge)}px`;
  }, [text, at]);
  return (
    <span
      ref={ref}
      role="status"
      className="pointer-events-none absolute w-max max-w-[94%] -translate-x-1/2 text-balance rounded-[6px] bg-ink/85 px-2 py-0.5 text-center font-semibold text-surface"
      style={{ left: `${at * 100}%`, top, fontSize: size }}
    >
      {text}
    </span>
  );
}

/** Часы на стене — цюрихское время, раз в полминуты. До первого хода стрелки стоят на 10:10, как на витрине. */
function Clock({ x, y }: { x: number; y: number }) {
  const [time, setTime] = useState<[number, number] | null>(null);
  useEffect(() => {
    const read = () => {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
      const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
      setTime([n('hour'), n('minute')]);
    };
    read();
    const timer = window.setInterval(read, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [hh, mm] = time ?? [10, 10];
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={32} style={{ fill: WOOD }} />
      <circle r={27.5} style={{ fill: 'color-mix(in oklab, rgb(var(--surface)) 90%, rgb(var(--amber)))' }} />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} x1={0} y1={-24} x2={0} y2={i % 3 ? -21.5 : -19} className="stroke-ink/60" strokeWidth={i % 3 ? 1.2 : 2.2} transform={`rotate(${i * 30})`} />
      ))}
      <line x1={0} y1={3} x2={0} y2={-14} className="stroke-ink" strokeWidth={3} strokeLinecap="round" transform={`rotate(${((hh % 12) + mm / 60) * 30})`} />
      <line x1={0} y1={4} x2={0} y2={-21} className="stroke-ink" strokeWidth={1.8} strokeLinecap="round" transform={`rotate(${mm * 6})`} />
      <circle r={2.4} className="fill-loss" />
      <path d="M-21-12A24 24 0 0 1 2-24" className="stroke-surface/60" strokeWidth={2} fill="none" strokeLinecap="round" />
    </g>
  );
}

let ruler: CanvasRenderingContext2D | null = null;

/** Ширина строки шрифтом доски — холстом: SVG спрятанной раскладки (`TALL` на компьютере) мерит ноль. */
const chalkWidth = (text: string, size: number) => {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return roughly(text, size);
  ruler.font = `700 ${size}px ${getComputedStyle(document.body).fontFamily}`;
  return ruler.measureText(text).width;
};

/** Кружки с буквами справа в строке доски: кто из троих в этот день качается. */
function Crew({ crew, cy }: { crew: string[]; cy: number }) {
  return crew.map((c, j) => {
    const cx = 902 - (crew.length - 1 - j) * 18;
    return (
      <g key={j}>
        <circle cx={cx} cy={cy} r={7.6} fill="none" className="stroke-surface/60" strokeWidth={1.3} />
        <text x={cx} y={cy + 3.5} textAnchor="middle" className="fill-surface" opacity={0.9} style={{ font: '700 10px var(--font-sans), sans-serif' }}>
          {c}
        </text>
      </g>
    );
  });
}

/** Левый край текста строки — колонка плана. Правый — край доски. */
const TEXT_X = 722;
const BOARD_RIGHT = 912;

/**
 * Сегодня сделано: галочка мелом перед днём, лучший подход дня вместо плана
 * (подогнан по ширине, `board-fit.ts`), обводка дня и кружки троих. В две
 * строки кружки поднимаются к первой, вторая идёт под ними до края.
 */
function DoneRow({ y, text, crew }: { y: number; text: string; crew: string[] }) {
  const max = (crew.length ? 902 - (crew.length - 1) * 18 - 7.6 - 5 : BOARD_RIGHT) - TEXT_X;
  const wide = BOARD_RIGHT - TEXT_X;
  const [fit, setFit] = useState(() => fitDone(text, max, wide, roughly));
  useLayoutEffect(() => {
    let live = true;
    const measure = () => live && setFit(fitDone(text, max, wide, chalkWidth));
    measure();
    // Manrope приезжает с `swap`: до него мерили запасной шрифт.
    void document.fonts?.ready.then(measure);
    return () => {
      live = false;
    };
  }, [text, max, wide]);
  const two = fit.lines.length > 1;
  return (
    <>
      {/* Галочка — перед днём, на поле доски, обводка дня — сразу за ней: подход встаёт в ту же колонку, что план в остальных строках, и места ему больше. */}
      <path d={`M664.5 ${y - 7}L667 ${y - 4.5}L671.5 ${y - 10.5}`} fill="none" className="stroke-halo" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <text x={TEXT_X} y={two ? y - 7.5 : y - 0.5} className="fill-halo" style={{ fontSize: fit.size }}>
        {fit.lines.map((line, i) => (
          <tspan key={i} x={TEXT_X} dy={i ? fit.size + 0.5 : 0}>
            {line}
          </tspan>
        ))}
      </text>
      <Crew crew={crew} cy={two ? y - 11 : y - 5} />
      <ellipse cx={794} cy={y - 5.5} rx={120} ry={two ? 15.5 : 13} fill="none" className="stroke-surface/70" strokeWidth={2} transform={`rotate(-1.5 794 ${y - 5.5})`} />
    </>
  );
}

/** Доска с планом мелом. Справа в каждой строке — кружки с буквами: кто из троих в этот день качается. */
function Board({ board, goal }: { board: BoardRow[]; goal: string }) {
  return (
    <g>
      <rect x={652} y={50} width={282} height={244} rx={6} style={{ fill: WOOD }} />
      <path d="M656 58H930M656 286H930" className="stroke-ink/20" strokeWidth={1.2} />
      <rect x={662} y={60} width={262} height={224} rx={3} className="fill-chalkboard" />
      {/* Меловые разводы от тряпки. */}
      <path d="M690 250C730 238 790 262 840 246M700 214C760 206 800 224 880 210" className="stroke-surface/5" strokeWidth={10} strokeLinecap="round" fill="none" />
      <text x={906} y={92} textAnchor="end" className="fill-surface" style={{ font: '600 14px var(--font-sans), sans-serif' }} opacity={0.7}>
        {goal}
      </text>
      <line x1={680} y1={102} x2={906} y2={104} className="stroke-surface/40" strokeWidth={2} strokeLinecap="round" />
      {board.map((row, i) => {
        const y = 128 + i * 23.5;
        const room = 24 - row.crew.length * 3;
        return (
          <g key={row.day} style={{ font: `${row.today ? 700 : 500} 15.5px var(--font-sans), sans-serif` }}>
            <text x={682} y={y} className="fill-surface" opacity={row.today ? 1 : 0.62}>
              {row.day}
            </text>
            {row.done ? (
              <DoneRow y={y} text={row.done} crew={row.crew} />
            ) : (
              <>
                <text x={TEXT_X} y={y} className="fill-surface" opacity={row.today ? 1 : row.title === '—' ? 0.35 : 0.72}>
                  {row.title.length > room ? `${row.title.slice(0, room - 1)}…` : row.title}
                </text>
                <Crew crew={row.crew} cy={y - 5} />
                {row.today ? <ellipse cx={790} cy={y - 5} rx={124} ry={13} fill="none" className="stroke-surface/70" strokeWidth={2} transform={`rotate(-1.5 790 ${y - 5})`} /> : null}
              </>
            )}
          </g>
        );
      })}
      {/* Наведёшь на доску — мел у полочки пылит. */}
      <g className="gs-chalk fill-surface/60" opacity={0}>
        <circle cx={752} cy={272} r={2.2} />
        <circle cx={760} cy={266} r={1.5} />
        <circle cx={744} cy={268} r={1.2} />
      </g>
      <rect x={700} y={284} width={200} height={6} rx={2} style={{ fill: WOOD }} />
      <rect x={746} y={279} width={22} height={5} rx={2} className="fill-surface" />
      <rect x={776} y={280} width={8} height={4} rx={1.5} className="fill-surface/80" />
      <path d="M846 285C844 278 852 274 864 275C874 274 882 278 882 284Z" style={{ fill: 'color-mix(in oklab, rgb(var(--ink)) 35%, rgb(var(--surface)))' }} />
    </g>
  );
}

type Shared = {
  mood: Mood;
  still: boolean;
  look: Look;
  showcase: Showcase | 'rest';
  board: BoardRow[];
  goal: string;
  links: SceneLink[];
  line: string;
  said: number;
  music: boolean;
  legend: Legend | null;
  legends: LegendWords[];
  food: FridgeGroup[];
  trained: Trained | null;
  pugTitle: string;
  sceneLabel: string;
  onPoke: () => void;
  onMusic: () => void;
  onLegend: (id: Legend) => void;
};

/** Сам подвал в одной раскладке: широкой или высокой. */
function Basement({ L, ...s }: Shared & { L: Layout }) {
  const t = useTranslations('gym');
  const id = `gs${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const room = useRef<HTMLDivElement | null>(null);
  const { mood, still, look } = s;
  const { w, h, floor } = L;
  const [lx, ly] = L.lamp;
  const dark = mood !== 'day';
  const blocks = useMemo(() => blocksOf(w, floor), [w, floor]);

  const wall = `color-mix(in oklab, rgb(var(--ink)) ${WALL[mood]}%, rgb(var(--sunk)))`;
  /** Цвет вполовину утонувший в стене — то же, что полупрозрачность, но непрозрачный: в sRGB смешение и есть наложение. */
  const shade = (c: string) => `color-mix(in srgb, ${c} 50%, ${wall})`;
  const wallLine = dark ? 'rgb(var(--surface) / 0.07)' : 'rgb(var(--ink) / 0.09)';
  const floorFill = `color-mix(in oklab, rgb(var(--ink)) ${Math.min(90, WALL[mood] + 46)}%, rgb(var(--sunk)))`;
  const sky0 =
    mood === 'day'
      ? ['rgb(var(--surface))', 'rgb(var(--water))']
      : mood === 'dusk'
        ? ['color-mix(in oklab, rgb(var(--deep)) 70%, rgb(var(--water)))', 'color-mix(in oklab, rgb(var(--halo)) 60%, rgb(var(--water)))']
        : mood === 'blood'
          ? ['color-mix(in oklab, rgb(var(--blood)) 22%, rgb(var(--deep)))', 'color-mix(in oklab, rgb(var(--blood)) 45%, rgb(var(--deep)))']
          : ['rgb(var(--deep))', 'color-mix(in oklab, rgb(var(--deep)) 80%, rgb(var(--water)))'];
  const blood = mood === 'blood';
  const cloud = dark
    ? `color-mix(in oklab, rgb(var(--blood)) ${blood ? 22 : 0}%, color-mix(in oklab, rgb(var(--deep)) 62%, rgb(var(--water))))`
    : `color-mix(in oklab, rgb(var(--surface)) ${Math.round(100 - look.overcast * 40)}%, rgb(var(--ink)))`;
  // Кровавая луна светит и сквозь тучи, только тусклее, — как над айсбергом:
  // в пасмурную ночь её иначе не было бы вовсе. Солнце за тучами луча не даёт.
  const moonlit = blood ? 1 - 0.6 * look.overcast : 0;
  const beam = blood ? BEAM.blood * moonlit : look.overcast < 0.7 ? BEAM[mood] : 0;
  const [mx, my] = move(L.place.window, 160, 66);
  const fall = dark ? 'rgb(var(--surface) / 0.55)' : 'rgb(var(--ink) / 0.35)';
  const tilt = (-look.wind * 22).toFixed(1);
  const onStool = s.food.slice(0, 2);
  // Полки полные: сначала съеденное сегодня, остальное — постоянный запас.
  const onShelves = stocked(s.food, 12);
  const plates = platesFor(s.trained?.barKg ?? null);
  // Мел на полу: чем больше подходов сегодня, тем больше следов — до восьми.
  const chalk = s.trained ? Math.min(8, Math.max(2, Math.ceil(s.trained.sets / 3))) : 0;
  const shownAt = s.legends.findIndex((l) => l.id === s.legend);
  const shown = shownAt >= 0 ? s.legends[shownAt] : null;
  // Пол в перспективе: швы сходятся к точке за мопсом.
  const vy = floor - 198;
  const spread = (h - vy) / (floor - vy);
  const seams = Math.ceil(w / 2 / 84) + 2;
  // Предмет на своём месте в этой раскладке; `null` — в ней его нет.
  const at = (item: Item, node: React.ReactNode) => (L.place[item] === null ? null : <g transform={transformOf(L.place[item])}>{node}</g>);
  const box = (b: Box) => ({ left: pct(b[0], w), top: pct(b[1], h), width: pct(b[2], w), height: pct(b[3], h) });

  // Лампу раскачивает толчок поверх её собственного качания, а не замена
  // качания: замена начиналась бы с нуля и дёргала лампу с того угла, где
  // она была. Пока толчок идёт, второй не начинается.
  const swing = () => {
    const layers = room.current?.querySelectorAll<HTMLElement>('.gs-kick');
    if (!layers?.length || still || layers[0].classList.contains('gs-kicked')) return;
    layers.forEach((layer) => layer.classList.add('gs-kicked'));
  };

  // Отклик предметов — CSS по `:has()`, без состояния: ссылка лежит поверх
  // сцены, а двигается то, что нарисовано под ней.
  const css = `
.${id} .gs-door{transition:transform .55s cubic-bezier(.2,.8,.2,1);transform-box:fill-box;transform-origin:100% 50%}
.${id}:has(a[data-kind=food]:is(:hover,:focus-visible)) .gs-door{transform:scaleX(.1)}
.${id} .gs-cold{opacity:0;transition:opacity .4s}
.${id}:has(a[data-kind=food]:is(:hover,:focus-visible)) .gs-cold{opacity:1}
.${id} .gs-bar{transition:transform .35s cubic-bezier(.2,.8,.2,1)}
.${id}:has(a[data-kind=workout]:is(:hover,:focus-visible)) .gs-bar{transform:translateY(-12px)}
.${id} .gs-puff{opacity:0;transform-box:fill-box;transform-origin:50% 100%}
.${id}:has(a[data-kind=workout]:is(:hover,:focus-visible)) .gs-puff{animation:gs-puff 1.3s ease-out}
.${id} .gs-zzz{opacity:0;transition:opacity .4s,transform .8s;transform:translateY(6px)}
.${id}:has(a[data-kind=sleep]:is(:hover,:focus-visible)) .gs-zzz{opacity:1;transform:none}
.${id} .gs-pillow{transition:transform .4s;transform-box:fill-box;transform-origin:50% 100%}
.${id}:has(a[data-kind=sleep]:is(:hover,:focus-visible)) .gs-pillow{transform:scale(1.06,1.18)}
.${id} .gs-chalk{transition:opacity .4s}
.${id}:has(a[data-kind=plan]:is(:hover,:focus-visible)) .gs-chalk{opacity:1}
.${id} .gs-label{opacity:.42;transform:var(--at);transition:opacity .3s,transform .35s cubic-bezier(.2,.8,.2,1)}
.${id} a:is(:hover,:focus-visible) .gs-label{opacity:1;transform:var(--at) scale(1.18)}
@media (hover:none){.${id} .gs-label{opacity:.78}}
.${id} .gs-tilt{transition:transform .5s cubic-bezier(.2,.8,.2,1.4);transform-box:fill-box;transform-origin:50% 0}
.${id} .gs-frame:hover .gs-tilt{transform:rotate(-5deg)}
.${id} .gs-sway{animation:gs-sway 5.5s cubic-bezier(.37,0,.63,1) infinite alternate;will-change:transform}
.${id} .gs-kicked{animation:gs-kick 2.8s cubic-bezier(.37,0,.63,1);will-change:transform}
.${id} .gs-dbs:hover .gs-db{animation:gs-clink .38s ease-in-out}
.${id} .gs-tree:hover .gs-hang{animation:gs-hang 1.1s ease-in-out}
.${id} .gs-hang{transform-box:fill-box;transform-origin:50% 50%}
.${id} .gs-cat{transform:translateX(-60px)}
.${id} .gs-window:hover .gs-cat{animation:gs-cat 5s linear}
.${id} .gs-note{opacity:0}
.${id}.gs-music .gs-note{animation:gs-note 1.8s ease-out infinite}
.${id}.gs-music .gs-cone{animation:gs-beat .45s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:50% 50%}
.${id} .gs-drift{animation:gs-drift 38s ease-in-out infinite alternate}
.${id} .gs-rain{animation:gs-rain .55s linear infinite}
.${id} .gs-snow{animation:gs-snow 7s linear infinite}
.${id} .gs-flash{opacity:0;animation:thunder 7s linear infinite}
.${id} .gs-caret{animation:gs-caret 1s steps(1,end) infinite}
@keyframes gs-caret{50%{opacity:0}}
@keyframes gs-puff{0%{opacity:.85;transform:translateY(0) scale(.5)}100%{opacity:0;transform:translateY(-30px) scale(1.7)}}
@keyframes gs-sway{from{transform:rotate(-2.4deg)}to{transform:rotate(2.4deg)}}
@keyframes gs-kick{0%{transform:rotate(0)}14%{transform:rotate(8deg)}38%{transform:rotate(-6deg)}62%{transform:rotate(3.6deg)}84%{transform:rotate(-1.4deg)}100%{transform:rotate(0)}}
@keyframes gs-clink{25%{transform:translateY(-2px) rotate(-3deg)}75%{transform:translateY(-1px) rotate(2deg)}}
@keyframes gs-hang{30%{transform:rotate(4deg)}70%{transform:rotate(-3deg)}}
@keyframes gs-cat{to{transform:translateX(260px)}}
@keyframes gs-note{0%{opacity:0;transform:translate(0,0)}20%{opacity:.9}100%{opacity:0;transform:translate(10px,-34px)}}
@keyframes gs-beat{to{transform:scale(1.18)}}
@keyframes gs-drift{from{transform:translateX(-14px)}to{transform:translateX(14px)}}
@keyframes gs-rain{from{transform:translateY(-66px)}to{transform:translateY(0)}}
@keyframes gs-snow{from{transform:translateY(-66px)}to{transform:translateY(0)}}
@media (prefers-reduced-motion: reduce){.${id} *{transition:none!important}.${id} .gs-caret{display:none}}`;

  const labelColor = (on: 'wall' | 'chalk' | 'light') => (on === 'chalk' ? 'rgb(var(--surface))' : on === 'light' ? 'rgb(var(--ink))' : dark ? 'rgb(var(--surface))' : 'rgb(var(--ink))');

  return (
    <div
      ref={room}
      className={`${id} ${s.music ? 'gs-music' : ''} relative w-full overflow-hidden rounded-[10px] [container-type:inline-size]`}
      style={{ aspectRatio: `${w} / ${h}` }}
      aria-label={s.sceneLabel}
      role="group"
    >
      <style>{css}</style>
      <svg viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: sky0[0] }} />
            <stop offset="1" style={{ stopColor: sky0[1] }} />
          </linearGradient>
          {/* Спад света — по кривой и до нуля внутри сцены: пятно-эллипс
              обрезало градиент раньше, и на стене была видна дуга, где свет
              кончается. Теперь заливается вся сцена, а пятно — в градиенте. */}
          <radialGradient
            id={`${id}-light`}
            gradientUnits="userSpaceOnUse"
            cx={L.light.cx}
            cy={L.light.cy}
            r={L.light.r}
            gradientTransform={`translate(${L.light.cx} ${L.light.cy}) scale(1 ${L.light.sy}) translate(${-L.light.cx} ${-L.light.cy})`}
          >
            {[
              [0, 2],
              [0.25, 1.35],
              [0.5, 0.75],
              [0.7, 0.34],
              [0.85, 0.11],
              [1, 0]
            ].map(([offset, k]) => (
              <stop key={offset} offset={offset} style={{ stopColor: 'rgb(var(--halo))', stopOpacity: LIGHT[mood] * k }} />
            ))}
          </radialGradient>
          <linearGradient id={`${id}-cone`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'rgb(var(--halo))', stopOpacity: LIGHT[mood] * 0.9 }} />
            <stop offset="0.5" style={{ stopColor: 'rgb(var(--halo))', stopOpacity: LIGHT[mood] * 0.35 }} />
            <stop offset="1" style={{ stopColor: 'rgb(var(--halo))', stopOpacity: 0 }} />
          </linearGradient>
          <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: blood ? 'rgb(var(--blood))' : 'rgb(var(--halo))', stopOpacity: beam }} />
            <stop offset="1" style={{ stopColor: blood ? 'rgb(var(--blood))' : 'rgb(var(--halo))', stopOpacity: 0 }} />
          </linearGradient>
          {blood ? (
            <>
              {/* Луна — как над айсбергом: светлее сверху-слева, тёмный край снизу, зарево вокруг. */}
              <radialGradient id={`${id}-moon`} cx="0.38" cy="0.34" r="0.9">
                <stop offset="0" style={{ stopColor: 'color-mix(in oklab, rgb(var(--blood)) 70%, rgb(var(--halo)))' }} />
                <stop offset="0.55" style={{ stopColor: 'rgb(var(--blood))' }} />
                <stop offset="1" style={{ stopColor: 'color-mix(in oklab, rgb(var(--blood)) 55%, rgb(var(--deep)))' }} />
              </radialGradient>
              <radialGradient id={`${id}-glow`}>
                <stop offset="0" style={{ stopColor: 'rgb(var(--blood))', stopOpacity: 0.5 }} />
                <stop offset="1" style={{ stopColor: 'rgb(var(--blood))', stopOpacity: 0 }} />
              </radialGradient>
              {/* Свет из окна на стену вокруг него: светом, а не слоем поверх подвала. */}
              <radialGradient id={`${id}-spill`} gradientUnits="userSpaceOnUse" cx={mx} cy={my} r={280}>
                <stop offset="0" style={{ stopColor: 'rgb(var(--blood))', stopOpacity: 0.3 * moonlit }} />
                <stop offset="0.45" style={{ stopColor: 'rgb(var(--blood))', stopOpacity: 0.1 * moonlit }} />
                <stop offset="1" style={{ stopColor: 'rgb(var(--blood))', stopOpacity: 0 }} />
              </radialGradient>
            </>
          ) : null}
          {/* Стена темнее у потолка и у пола: свет лампочки до них не добивает. */}
          <linearGradient id={`${id}-wall`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0.22 }} />
            <stop offset="0.3" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0 }} />
            <stop offset="0.86" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0 }} />
            <stop offset="1" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0.26 }} />
          </linearGradient>
          <linearGradient id={`${id}-floor`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0.3 }} />
            <stop offset="0.35" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0 }} />
            <stop offset="1" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0.16 }} />
          </linearGradient>
          <linearGradient id={`${id}-fridge`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: 'color-mix(in oklab, rgb(var(--surface)) 94%, rgb(var(--ink)))' }} />
            <stop offset="1" style={{ stopColor: 'color-mix(in oklab, rgb(var(--surface)) 78%, rgb(var(--ink)))' }} />
          </linearGradient>
          <radialGradient id={`${id}-corner`} cx="0.5" cy="0.45" r="0.75">
            <stop offset="0.6" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: 0 }} />
            <stop offset="1" style={{ stopColor: 'rgb(var(--ink))', stopOpacity: dark ? 0.45 : 0.26 }} />
          </radialGradient>
          <clipPath id={`${id}-window`}>
            <rect x={74} y={34} width={172} height={66} rx={3} />
          </clipPath>
        </defs>

        {/* Стена из бетонных блоков. */}
        <rect width={w} height={floor} style={{ fill: wall }} />
        {blocks.map(({ x, y, k }) => (
          <rect key={`${x}:${y}`} x={x + 1.5} y={y + 1.5} width={117} height={43} rx={1.5} style={{ fill: k > 0 ? 'rgb(var(--surface))' : 'rgb(var(--ink))' }} opacity={Math.abs(k) * (dark ? 0.05 : 0.07)} />
        ))}
        <g style={{ stroke: wallLine }} strokeWidth={2.5}>
          {blocks.map(({ x, y }) => (
            <path key={`${x}:${y}`} d={`M${x} ${y}H${x + 120}M${x} ${y}V${y + 46}`} />
          ))}
        </g>
        <rect width={w} height={floor} fill={`url(#${id}-wall)`} />
        {/* Трещины ветками и подтёк от трубы. */}
        <g className="stroke-ink/25" strokeWidth={1.3} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {L.cracks.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        {L.drip !== null ? (
          <>
            <ellipse cx={L.drip + 8} cy={22} rx={58} ry={30} className="fill-ink/5" />
            <path d={`M${L.drip} 30C${L.drip - 2} 60 ${L.drip + 4} 90 ${L.drip} 120`} className="stroke-ink/10" strokeWidth={6} strokeLinecap="round" fill="none" />
          </>
        ) : null}
        {blood ? <rect width={w} height={floor} fill={`url(#${id}-spill)`} pointerEvents="none" /> : null}

        {/* Трубы под потолком: блик сверху, хомуты, вентиль. */}
        <g>
          <rect x={0} y={4} width={w} height={10} rx={5} style={{ fill: STEEL }} />
          <rect x={0} y={5.5} width={w} height={2} className="fill-surface/15" />
          <rect x={0} y={17} width={w} height={6} rx={3} style={{ fill: RUST }} opacity={0.8} />
          {L.vents.map((x) => (
            <rect key={x} x={x} y={0} width={8} height={26} rx={2} className="fill-ink/60" />
          ))}
          <circle cx={L.valve} cy={9} r={9} fill="none" className="stroke-loss/80" strokeWidth={3} />
          <path d={`M${L.valve - 9} 9H${L.valve + 9}M${L.valve} 0V18`} className="stroke-loss/80" strokeWidth={2} />
        </g>

        {/* Окошко у самой земли: небо и погода — цюрихские, сейчас. */}
        {at(
          'window',
          <g className="gs-window">
            <rect x={66} y={26} width={188} height={82} rx={5} style={{ fill: 'color-mix(in oklab, rgb(var(--ink)) 70%, rgb(var(--sunk)))' }} />
            <rect x={74} y={34} width={172} height={66} rx={3} fill={`url(#${id}-sky)`} />
            <g clipPath={`url(#${id}-window)`}>
              {/* Звёзды; у кровавой луны они тусклее, а рядом с ней их не видно. */}
              {dark && look.overcast < 0.5
                ? [
                    [96, 48],
                    [130, 42],
                    [176, 54],
                    [214, 44],
                    [228, 62],
                    [150, 66]
                  ]
                    .filter(([x]) => !blood || x < MOON[0] - 30)
                    .map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.3} className="fill-surface" opacity={mood === 'dusk' ? 0.35 : blood ? 0.45 : 0.8} />)
                : null}
              {blood ? (
                <g opacity={0.5 + 0.5 * (1 - look.overcast)}>
                  <circle cx={MOON[0]} cy={MOON[1]} r={36} fill={`url(#${id}-glow)`} />
                  <circle cx={MOON[0]} cy={MOON[1]} r={12} fill={`url(#${id}-moon)`} />
                </g>
              ) : look.overcast < 0.7 ? (
                <g opacity={1 - look.overcast}>
                  {mood === 'night' ? <circle cx={206} cy={52} r={9} className="fill-surface" opacity={0.85} /> : null}
                  {mood === 'day' ? <circle cx={214} cy={48} r={14} className="fill-halo" opacity={0.9} /> : null}
                </g>
              ) : null}
              {/* Тучи: чем пасмурнее, тем их больше и тем они серее. */}
              {look.overcast > 0 ? (
                <g className={still ? undefined : 'gs-drift'} style={{ fill: cloud }} opacity={0.5 + look.overcast * 0.5}>
                  {look.overcast > 0.6 ? <rect x={60} y={30} width={200} height={40} opacity={look.overcast - 0.4} /> : null}
                  {[
                    [104, 50, 1],
                    [178, 44, 1.2],
                    [236, 56, 0.9],
                    [140, 64, 0.8],
                    [90, 40, 0.7]
                  ]
                    .slice(0, look.overcast > 0.6 ? 5 : 3)
                    .map(([cx, cy, k], i) => (
                      <g key={i} transform={`translate(${cx} ${cy}) scale(${k})`}>
                        <ellipse rx={17} ry={7} />
                        <ellipse cx={-10} cy={2} rx={10} ry={6} />
                        <ellipse cx={11} cy={2} rx={11} ry={6} />
                        <ellipse cx={2} cy={-5} rx={10} ry={7} />
                      </g>
                    ))}
                </g>
              ) : null}
              {look.storm ? (
                <g className={still ? undefined : 'gs-flash'}>
                  <rect x={74} y={34} width={172} height={66} className="fill-surface" opacity={0.7} />
                  <path d="M170 34L160 54H168L156 76" fill="none" className="stroke-halo" strokeWidth={2.4} strokeLinejoin="round" />
                </g>
              ) : null}
              {/* Трава на уровне земли: окно в подвале — у самой земли. */}
              <path
                d="M74 100L80 88L84 100L90 84L95 100L101 90L106 100L113 86L118 100L126 90L131 100L139 84L144 100L152 92L157 100L165 86L170 100L178 90L184 100L191 84L197 100L204 91L210 100L217 86L222 100L230 90L236 100L242 86L246 100Z"
                style={{
                  fill:
                    look.fall === 'snow'
                      ? 'color-mix(in oklab, rgb(var(--surface)) 80%, rgb(var(--water)))'
                      : dark
                        ? 'color-mix(in oklab, rgb(var(--win)) 35%, rgb(var(--deep)))'
                        : 'color-mix(in oklab, rgb(var(--win)) 70%, rgb(var(--surface)))'
                }}
              />
              {/* Дождь и снег: две копии раскладки друг над другом — цикл без шва. */}
              {look.fall !== 'none' && look.fall !== 'snow' ? (
                <g transform={`skewX(${tilt})`} style={{ transformOrigin: '160px 100px' }}>
                  <g className={still ? undefined : 'gs-rain'} style={{ animationDuration: look.fall === 'drizzle' ? '0.9s' : look.fall === 'pour' ? '0.4s' : undefined }}>
                    {[0, 66].map((dy) =>
                      DROPS.slice(0, look.fall === 'drizzle' ? 14 : look.fall === 'pour' ? 34 : 24).map((d, i) => (
                        <line key={`${dy}:${i}`} x1={d.x} y1={d.y + dy} x2={d.x} y2={d.y + dy + (look.fall === 'drizzle' ? 4 : 8)} style={{ stroke: fall }} strokeWidth={1} strokeLinecap="round" />
                      ))
                    )}
                  </g>
                </g>
              ) : null}
              {look.fall === 'snow' ? (
                <g className={still ? undefined : 'gs-snow'}>
                  {[0, 66].map((dy) => FLAKES.map((f, i) => <circle key={`${dy}:${i}`} cx={f.x} cy={f.y + dy} r={f.r} className={dark ? 'fill-surface/80' : 'fill-surface'} />))}
                </g>
              ) : null}
              {/* Кот: проходит по траве, если засмотреться на окно. */}
              <g className="gs-cat" style={{ fill: 'color-mix(in oklab, rgb(var(--ink)) 85%, rgb(var(--sunk)))' }}>
                <ellipse cx={20} cy={91} rx={11} ry={5} />
                <circle cx={32} cy={86} r={4.4} />
                <path d="M29 83L30 78L33 82ZM33 82L36 78L36.5 83Z" />
                <path d="M10 90C4 88 3 82 6 78" fill="none" style={{ stroke: 'color-mix(in oklab, rgb(var(--ink)) 85%, rgb(var(--sunk)))' }} strokeWidth={2.4} strokeLinecap="round" />
                <rect x={12} y={94} width={2.4} height={6} />
                <rect x={26} y={94} width={2.4} height={6} />
              </g>
              {look.fog ? (
                <>
                  <rect x={74} y={34} width={172} height={66} style={{ fill: dark ? 'rgb(var(--water) / 0.32)' : 'rgb(var(--surface) / 0.62)' }} />
                  <ellipse cx={130} cy={88} rx={70} ry={14} style={{ fill: dark ? 'rgb(var(--water) / 0.25)' : 'rgb(var(--surface) / 0.5)' }} />
                </>
              ) : null}
            </g>
            <g style={{ fill: 'color-mix(in oklab, rgb(var(--ink)) 70%, rgb(var(--sunk)))' }}>
              {[112, 152, 192, 230].map((x) => (
                <rect key={x} x={x} y={34} width={4} height={66} />
              ))}
            </g>
            {/* Стекло: блик. Наведение ловит весь проём. */}
            <path d="M78 98L100 36H108L86 98Z" className="fill-surface/10" />
            <rect x={66} y={26} width={188} height={82} fill="transparent" />
          </g>
        )}

        {/* Зона толчка лампы — в сцене и неподвижная: качайся она вместе с
            лампой, уезжала бы из-под курсора и возвращалась под него, и лампу
            дёргало бы без конца — так и было у правого нижнего края. Сама
            лампа — своим слоем ниже. Над окном — провод идёт по стеклу, — но
            под портретами: иначе край портрета рядом с лампой качал её вместо
            подписи. */}
        <rect x={lx - 28} y={0} width={56} height={ly + 28} fill="transparent" className="cursor-pointer" onPointerEnter={swing} onClick={swing} />

        {/* Зал славы: мопсы-легенды. Ронни — первый, Левроун — второй. */}
        {s.legends.map((l, i) => (
          <Portrait key={l.id} who={l.id} {...(L.hall[i] ?? L.hall[L.hall.length - 1])} s={L.hallScale} title={l.title} name={l.name} onPick={() => s.onLegend(l.id)} />
        ))}

        {/* Лозунг краской по бетону, над стойкой. */}
        {at(
          'slogan',
          <text x={130} y={134} textAnchor="middle" className="fill-surface" opacity={dark ? 0.32 : 0.55} style={{ font: '800 17px var(--font-sans), sans-serif', letterSpacing: '0.12em' }}>
            {t('slogan')}
          </text>
        )}
        {L.clock ? <Clock x={L.clock[0]} y={L.clock[1]} /> : null}

        {at('board', <Board board={s.board} goal={s.goal} />)}

        {/* Кроссовер у дальней стены — за мопсом, но перед доской: доска висит
            на стене, а рама стоит перед стеной. На телефоне рама заходит на
            нижний угол доски — под строками плана, а не поверх них. Полутень —
            цветом, заранее смешанным со стеной, а не прозрачностью: сквозь
            полупрозрачную раму доска просвечивала бы. */}
        {at(
          'cross',
          <g style={{ fill: shade(STEEL) }}>
            <rect x={318} y={150} width={12} height={298} />
            <rect x={630} y={150} width={12} height={298} />
            <rect x={312} y={144} width={336} height={10} rx={3} />
            <rect x={296} y={372} width={22} height={74} rx={2} style={{ fill: shade(IRON) }} />
            <rect x={642} y={372} width={22} height={74} rx={2} style={{ fill: shade(IRON) }} />
            <g style={{ fill: shade(INK), stroke: shade(INK) }}>
              <circle cx={340} cy={166} r={6} stroke="none" />
              <circle cx={620} cy={166} r={6} stroke="none" />
              <line x1={340} y1={166} x2={346} y2={300} strokeWidth={1.5} />
              <line x1={620} y1={166} x2={614} y2={300} strokeWidth={1.5} />
              <rect x={341} y={298} width={10} height={14} rx={3} stroke="none" />
              <rect x={609} y={298} width={10} height={14} rx={3} stroke="none" />
            </g>
          </g>
        )}

        {/* Пол — старое резиновое покрытие плитами, швы сходятся к точке за мопсом. */}
        <rect y={floor} width={w} height={h - floor} style={{ fill: floorFill }} />
        <g style={{ stroke: dark ? 'rgb(var(--surface) / 0.06)' : 'rgb(var(--ink) / 0.14)' }} strokeWidth={1.6}>
          {Array.from({ length: seams * 2 + 1 }, (_, k) => k - seams).map((i) => (
            <line key={i} x1={w / 2 + i * 84} y1={floor} x2={w / 2 + i * 84 * spread} y2={h} />
          ))}
          {[0.18, 0.42, 0.75].map((f) => (
            <line key={f} x1={0} y1={floor + (h - floor) * f} x2={w} y2={floor + (h - floor) * f} />
          ))}
        </g>
        <rect y={floor} width={w} height={h - floor} fill={`url(#${id}-floor)`} />

        {/* Луч из окна на пол — днём, когда не затянуто, и красный — от кровавой луны. */}
        {beam ? <path d={L.beam} fill={`url(#${id}-beam)`} pointerEvents="none" /> : null}

        {/* Стойка со штангой — тренировка. Ржавая, с лямками и поясом, рядом мел. */}
        {at(
          'rack',
          <g>
            <g style={{ fill: STEEL }}>
              <rect x={48} y={150} width={11} height={300} />
              <rect x={206} y={150} width={11} height={300} />
              <rect x={44} y={146} width={177} height={10} rx={3} />
              <rect x={34} y={444} width={196} height={8} rx={3} />
              <rect x={52} y={238} width={24} height={8} rx={2} />
              <rect x={189} y={238} width={24} height={8} rx={2} />
              {[180, 210, 270, 300, 330].map((y) => (
                <circle key={y} cx={53.5} cy={y} r={1.6} className="fill-ink/40" />
              ))}
            </g>
            <g className="fill-surface/15">
              <rect x={48} y={150} width={2.4} height={300} />
              <rect x={206} y={150} width={2.4} height={300} />
              <rect x={44} y={146} width={177} height={2} />
            </g>
            <path d="M59 300L57 320M217 280L219 305" style={{ stroke: RUST }} strokeWidth={3} opacity={0.6} />
            <g className="gs-bar">
              <rect x={30} y={234} width={206} height={6} rx={3} className="fill-sunk" />
              <rect x={30} y={234} width={206} height={1.6} rx={0.8} className="fill-surface/40" />
              {/* Блины — вес лучшего подхода со штангой сегодня; без тренировки гриф пустой. */}
              {plates.flatMap((kg, i) =>
                [
                  [50, 32][i],
                  [214, 232][i]
                ].map((x) => (
                  <g key={`${x}-${kg}`}>
                    <rect x={x - 7} y={237 - PLATE_H[kg] / 2} width={14} height={PLATE_H[kg]} rx={3} style={{ fill: IRON }} />
                    <rect x={x - 6} y={239 - PLATE_H[kg] / 2} width={2} height={PLATE_H[kg] - 4} rx={1} style={{ fill: IRON_EDGE }} />
                  </g>
                ))
              )}
              {/* Мел на грифе — там, где держали. */}
              {s.trained ? (
                <g className="fill-surface/70">
                  <rect x={98} y={234} width={16} height={6} rx={2} />
                  <rect x={152} y={234} width={16} height={6} rx={2} />
                </g>
              ) : null}
            </g>
            <path d="M66 246C64 266 70 282 66 300M72 246C72 268 78 284 74 302" style={{ stroke: 'color-mix(in oklab, rgb(var(--loss)) 55%, rgb(var(--ink)))' }} strokeWidth={4} fill="none" strokeLinecap="round" />
            <rect x={203} y={300} width={16} height={56} rx={4} style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 45%, rgb(var(--ink)))' }} />
            <rect x={205} y={318} width={12} height={8} rx={1.5} className="fill-sunk/80" />
            <rect x={128} y={404} width={8} height={44} className="fill-ink/60" />
            <rect x={114} y={444} width={36} height={6} rx={2} className="fill-ink/60" />
            <path d="M108 394H156L150 406H114Z" style={{ fill: STEEL }} />
            {/* После тренировки мела в миске меньше, а вокруг натоптано. */}
            <path d={s.trained ? "M114 394C122 390 142 390 150 394Z" : "M112 394C118 386 146 386 152 394Z"} className="fill-surface" />
            <g className="gs-puff fill-surface/80">
              <circle cx={124} cy={380} r={5} />
              <circle cx={136} cy={374} r={6} />
              <circle cx={146} cy={382} r={4} />
            </g>
            <circle cx={160} cy={446} r={2} className="fill-surface/60" />
            <circle cx={168} cy={447} r={1.4} className="fill-surface/50" />
            {chalk ? (
              <g className="fill-surface/55">
                {[[98, 447, 4, 1.6], [176, 448, 5, 1.8], [118, 450, 3, 1.2], [190, 446, 3.4, 1.4], [86, 449, 2.6, 1], [140, 451, 4.4, 1.5], [204, 449, 3, 1.2], [72, 447, 2.4, 1]]
                  .slice(0, chalk)
                  .map(([cx, cy, rx, ry]) => (
                    <ellipse key={cx} cx={cx} cy={cy} rx={rx} ry={ry} />
                  ))}
                {/* Ладонь в меле на стойке — держались. */}
                <path d="M207 262c3-2 7-2 9 1l1 9c-3 2-7 2-10 0z" opacity={0.7} />
              </g>
            ) : null}
            {/* Рекорд сегодня — медаль на перекладине стойки; наведёшь — какой. */}
            {s.trained?.record ? (
              <g className="gs-medal">
                <title>{s.trained.record}</title>
                <path d="M144 156L150 178L156 156" fill="none" className="stroke-loss" strokeWidth={4} strokeLinejoin="round" />
                <circle cx={150} cy={187} r={10} style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 55%, rgb(var(--halo)))' }} className="stroke-ink/50" strokeWidth={1.2} />
                <circle cx={150} cy={187} r={6} fill="none" className="stroke-amber" strokeWidth={1.2} />
                <path d="M150 182l1.4 3 3.2.4-2.4 2.2.7 3.2-2.9-1.6-2.9 1.6.7-3.2-2.4-2.2 3.2-.4z" className="fill-amber" />
              </g>
            ) : null}
          </g>
        )}

        {/* Стойка для блинов: блины висят на рогах, рога — из стойки. */}
        {at(
          'tree',
          <g className="gs-tree">
            <rect x={277} y={318} width={9} height={130} style={{ fill: STEEL }} />
            <rect x={258} y={443} width={48} height={7} rx={2} style={{ fill: STEEL }} />
            <rect x={277} y={318} width={2.2} height={130} className="fill-surface/15" />
            {[
              [350, -1, 20],
              [400, -1, 26],
              [372, 1, 22],
              [418, 1, 18]
            ].map(([y, side, r]) => {
              const peg = side < 0 ? 262 : 286;
              const cx = side < 0 ? 268 : 296;
              return (
                <g key={y}>
                  <rect x={peg} y={y - 2.5} width={15} height={5} rx={2} style={{ fill: STEEL }} />
                  <g className="gs-hang">
                    <ellipse cx={cx - side * 3} cy={y} rx={6} ry={r} style={{ fill: IRON }} />
                    <ellipse cx={cx} cy={y} rx={6} ry={r} style={{ fill: IRON }} className="stroke-surface/10" strokeWidth={1} />
                    <ellipse cx={cx} cy={y} rx={2.4} ry={r * 0.2} style={{ fill: CHROME }} />
                  </g>
                  <rect x={side < 0 ? peg - 2 : peg + 13} y={y - 3} width={4} height={6} rx={1.5} style={{ fill: STEEL }} />
                </g>
              );
            })}
          </g>
        )}

        {/* Гантельный ряд: две полки, гантели лежат торцами к нам; гири на полу. */}
        {at(
          'dbs',
          <g>
            <g className="gs-dbs">
              <rect x={600} y={372} width={6} height={78} style={{ fill: STEEL }} />
              <rect x={738} y={372} width={6} height={78} style={{ fill: STEEL }} />
              <rect x={596} y={398} width={152} height={5} rx={1.5} style={{ fill: STEEL }} />
              <rect x={596} y={426} width={152} height={5} rx={1.5} style={{ fill: STEEL }} />
              <rect x={596} y={398} width={152} height={1.4} className="fill-surface/15" />
              {[...[8, 8.6, 9.2, 9.8, 10.4].map((r, i) => ({ x: 618 + i * 26, y: 398, r })), ...[11, 11.8, 12.6, 13.4].map((r, i) => ({ x: 622 + i * 33, y: 426, r }))].map(
                ({ x, y, r }) => {
                  const pts = Array.from({ length: 6 }, (_, k) => {
                    const a = (Math.PI / 3) * k + Math.PI / 6;
                    return `${(x + Math.cos(a) * r).toFixed(1)},${(y - r + Math.sin(a) * r).toFixed(1)}`;
                  }).join(' ');
                  return (
                    <g key={`${x}:${y}`} className="gs-db" style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}>
                      <polygon points={pts} style={{ fill: IRON }} className="stroke-ink/40" strokeWidth={1} />
                      <circle cx={x} cy={y - r} r={r * 0.32} style={{ fill: CHROME }} />
                    </g>
                  );
                }
              )}
            </g>
            <path d="M622 436C622 427 636 427 636 436" className="stroke-ink" strokeWidth={3.2} fill="none" />
            <circle cx={629} cy={439} r={9} style={{ fill: IRON }} />
            <path d="M684 432C684 421 702 421 702 432" className="stroke-ink" strokeWidth={3.6} fill="none" />
            <circle cx={693} cy={437} r={11} style={{ fill: IRON }} />
            <path d="M624 434Q629 431 634 434" className="stroke-surface/20" strokeWidth={1.2} fill="none" />
            {/* Сегодня работали гантелями — пара брошена на пол перед рядом, как положили
                после последнего подхода; гирей — гиря лежит на боку. */}
            {s.trained?.dumbbell
              ? [
                  [640, 466, -6],
                  [690, 470, 8]
                ].map(([x, y, tilt]) => (
                  <g key={x} transform={`rotate(${tilt} ${x} ${y})`}>
                    <rect x={x - 9} y={y - 1.6} width={18} height={3.2} rx={1} style={{ fill: CHROME }} />
                    <rect x={x - 17} y={y - 7} width={8} height={14} rx={2.4} style={{ fill: IRON }} className="stroke-ink/40" strokeWidth={1} />
                    <rect x={x + 9} y={y - 7} width={8} height={14} rx={2.4} style={{ fill: IRON }} className="stroke-ink/40" strokeWidth={1} />
                  </g>
                ))
              : null}
            {s.trained?.kettlebell ? (
              <g transform="rotate(-70 742 466)">
                <path d="M735 461C734 450 750 450 749 461" className="stroke-ink" strokeWidth={3.4} fill="none" />
                <circle cx={742} cy={466} r={10} style={{ fill: IRON }} />
              </g>
            ) : null}
          </g>
        )}

        {/* Магнитофон стоит на полу и включается нажатием. */}
        {at(
          'boombox',
          <g transform="translate(330 444)">
            <rect x={-22} y={10} width={6} height={3} rx={1} className="fill-ink/80" />
            <rect x={16} y={10} width={6} height={3} rx={1} className="fill-ink/80" />
            <rect x={-26} y={-13} width={52} height={24} rx={4} className="fill-ink/80" />
            <circle cx={-14} cy={-1} r={7} className="gs-cone fill-sunk/40" />
            <circle cx={14} cy={-1} r={7} className="gs-cone fill-sunk/40" />
            <rect x={-6} y={-7} width={12} height={8} rx={1.5} className="fill-sunk/30" />
            <path d="M-18-13C-18-21 18-21 18-13" className="stroke-ink/80" strokeWidth={2.4} fill="none" />
            <circle cx={20} cy={-9} r={1.4} className={s.music ? 'fill-loss' : 'fill-sunk/30'} />
            <g className="fill-surface" style={{ font: '700 13px var(--font-sans), sans-serif' }}>
              <text className="gs-note" x={-12} y={-21}>
                ♪
              </text>
              <text className="gs-note" x={6} y={-25} style={{ animationDelay: '0.6s' }}>
                ♫
              </text>
              <text className="gs-note" x={-2} y={-19} style={{ animationDelay: '1.2s' }}>
                ♪
              </text>
            </g>
          </g>
        )}

        {/* Холодильник — питание. Внутри — съеденное сегодня и запас: напитки, молочка, хлеб. */}
        {at(
          'fridge',
          <g>
            <rect x={792} y={300} width={140} height={152} rx={16} fill={`url(#${id}-fridge)`} className="stroke-ink/40" strokeWidth={3} />
            <rect x={800} y={358} width={124} height={88} rx={6} style={{ fill: 'color-mix(in oklab, rgb(var(--surface)) 94%, rgb(var(--water)))' }} />
            <rect x={800} y={358} width={124} height={88} rx={6} className="gs-cold fill-halo/25" />
            {[384, 410, 436].map((y) => (
              <line key={y} x1={802} y1={y} x2={922} y2={y} className="stroke-ink/25" strokeWidth={2} />
            ))}
            {onShelves.map((kind, i) => (
              // Съеденное сегодня — в полную силу, запас бледнее: сразу видно, что ели.
              <g key={`${kind}-${i}`} opacity={i < s.food.length ? 1 : 0.45}>
                <FoodIcon kind={kind} x={813 + (i % 4) * 33} y={[384, 410, 436][Math.floor(i / 4)] - FOOD_BOTTOM[kind]} />
              </g>
            ))}
            <rect x={794} y={302} width={136} height={50} rx={14} fill={`url(#${id}-fridge)`} />
            <line x1={794} y1={354} x2={930} y2={354} className="stroke-ink/30" strokeWidth={3} />
            <rect x={806} y={316} width={8} height={26} rx={3} style={{ fill: CHROME }} className="stroke-ink/30" strokeWidth={1} />
            <g className="gs-door">
              <rect x={794} y={356} width={136} height={94} rx={12} fill={`url(#${id}-fridge)`} className="stroke-ink/30" strokeWidth={2} />
              <rect x={806} y={366} width={8} height={40} rx={3} style={{ fill: CHROME }} className="stroke-ink/30" strokeWidth={1} />
              {/* Магниты: банан и пицца. Пиццу мопс не одобряет, но она висит. */}
              <path d="M858 380C866 392 882 392 890 380C882 386 866 386 858 380Z" className="fill-halo stroke-ink/40" strokeWidth={1.4} />
              <path d="M889 380.5L893 377" className="stroke-ink/60" strokeWidth={2} strokeLinecap="round" />
              <path d="M868 404L892 404L880 430Z" style={{ fill: 'color-mix(in oklab, rgb(var(--amber)) 60%, rgb(var(--surface)))' }} className="stroke-ink/40" strokeWidth={1.5} />
              <circle cx={876} cy={411} r={2.5} className="fill-loss/70" />
              <circle cx={884} cy={412} r={2.5} className="fill-loss/70" />
            </g>
            <rect x={798} y={304} width={4} height={140} rx={2} className="fill-surface/50" />
          </g>
        )}
        {/* Табурет у холодильника: на нём сегодняшняя еда, а пусто — полотенце. */}
        {at(
          'stool',
          <g>
            <rect x={744} y={404} width={46} height={6} rx={2} style={{ fill: WOOD }} />
            <rect x={744} y={404} width={46} height={1.4} className="fill-surface/20" />
            <rect x={748} y={410} width={5} height={38} style={{ fill: WOOD }} />
            <rect x={781} y={410} width={5} height={38} style={{ fill: WOOD }} />
            <rect x={750} y={428} width={34} height={3} style={{ fill: WOOD }} opacity={0.8} />
            {onStool.length ? (
              onStool.map((kind, i) => <FoodIcon key={`${kind}-${i}`} kind={kind} x={756 + i * 22} y={404 - FOOD_BOTTOM[kind]} />)
            ) : (
              <path d="M752 404C756 401 778 401 784 404L786 422C780 424 770 424 764 421Z" className="fill-surface/85 stroke-ink/30" strokeWidth={1} />
            )}
          </g>
        )}

        {/* Матрас на полу — сон. */}
        {at(
          'mattress',
          <g>
            <rect x={34} y={466} width={262} height={50} rx={14} style={{ fill: 'color-mix(in oklab, rgb(var(--note-sky)) 70%, rgb(var(--surface)))' }} className="stroke-ink/30" strokeWidth={3} />
            <path d="M40 506H290" className="stroke-ink/10" strokeWidth={4} />
            <rect x={44} y={458} width={74} height={30} rx={13} className="gs-pillow fill-surface stroke-ink/25" strokeWidth={2.5} />
            <path d="M140 470C170 462 220 464 250 472C262 476 270 488 266 500L150 504Z" style={{ fill: 'color-mix(in oklab, rgb(var(--note-mint)) 60%, rgb(var(--surface)))' }} className="stroke-ink/25" strokeWidth={2.5} />
            <g className="gs-zzz fill-surface" style={{ font: '800 22px var(--font-sans), sans-serif' }}>
              <text x={96} y={448}>
                z
              </text>
              <text x={114} y={434} style={{ fontSize: 16 }}>
                z
              </text>
              <text x={128} y={422} style={{ fontSize: 12 }}>
                z
              </text>
            </g>
          </g>
        )}

        {/* Свет: пятно от лампочки, углы темнее, пыль в свету. Ложится на всё,
            портреты и окно тоже: без него они смотрелись наклейками поверх
            подвала. Мышь свет не ловит: слои во всю сцену лежат поверх
            предметов и съедали бы их наведение. */}
        <rect width={w} height={h} fill={`url(#${id}-light)`} className={still ? undefined : 'animate-gym-flicker'} pointerEvents="none" />
        <rect width={w} height={h} fill={`url(#${id}-corner)`} pointerEvents="none" />
        {still
          ? null
          : [0, 1, 2, 3, 4, 5].map((i) => (
              <circle key={i} cx={lx - 90 + i * 34} cy={ly + 82 + (i % 3) * 60} r={1.6} className="animate-gym-mote fill-halo" style={{ animationDelay: `${-i * 2.3}s`, opacity: 0 }} pointerEvents="none" />
            ))}
      </svg>

      {/* Зерно старой фотографии: картинкой, а не фильтром в сцене — сцена
          перерисовывается каждый кадр (лампочка качается), картинка — нет. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.09] mix-blend-multiply"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E\")"
        }}
      />

      {/* Лампочка на проводе с конусом света — своими слоями поверх сцены, а
          не частью её SVG: качание SVG-группы заставляло перерисовывать весь
          подвал каждый кадр, и лампа шла рывками. Слои поворачивает видеокарта.
          Качается сама, по синусу; толкнёшь — раскачается и затухнет.
          Конус — отдельным слоем со `screen`: так он высветляет то, на что
          падает, как настоящий свет, а не заливает молоком. С лампой в одном
          слое смешивать было бы не с чем — провод и патрон под `screen`
          пропали бы. Слои одинаковые и качаются одними анимациями. */}
      {(['cone', 'bulb'] as const).map((part) => (
        <div
          key={part}
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{ left: pct(lx - 190, w), top: 0, width: pct(380, w), height: pct(floor, h), mixBlendMode: part === 'cone' ? 'screen' : undefined }}
        >
          <div className={still ? 'h-full w-full' : 'gs-sway h-full w-full'} style={{ transformOrigin: '50% 0' }}>
            <div
              className="gs-kick h-full w-full"
              style={{ transformOrigin: '50% 0' }}
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget) e.currentTarget.classList.remove('gs-kicked');
              }}
            >
              <svg viewBox={`${lx - 190} 0 380 ${floor}`} className="h-full w-full overflow-visible">
                {part === 'cone' ? (
                  <path d={`M${lx - 14} ${ly + 10}L${lx + 14} ${ly + 10}L${lx + 180} ${floor}L${lx - 180} ${floor}Z`} fill={`url(#${id}-cone)`} />
                ) : (
                  <>
                    <line x1={lx} y1={0} x2={lx} y2={ly - 14} className="stroke-ink/80" strokeWidth={2.5} />
                    <rect x={lx - 7} y={ly - 20} width={14} height={10} rx={2} className="fill-ink/80" />
                    <circle cx={lx} cy={ly} r={12} className="fill-halo stroke-ink/30" strokeWidth={2} />
                    <circle cx={lx - 4} cy={ly - 4} r={3.4} className="fill-surface/70" />
                  </>
                )}
              </svg>
            </div>
          </div>
        </div>
      ))}

      {/* Мопс: рисунок 320 × 300 ложится полом на пол подвала, серединой — под лампочку. */}
      <div className="pointer-events-none absolute" style={box(L.pug)}>
        <PugRig
          motion={s.showcase === 'rest' ? 'rest' : s.showcase}
          gear="barbell"
          view={s.showcase === 'rest' ? 'front' : 'side'}
          plate={s.showcase === 'rest' ? undefined : PLATES[s.showcase]}
          title={s.pugTitle}
          className="h-full w-full"
        />
      </div>
      {/* Ткнуть в мопса: огрызнётся новой фразой. */}
      <button type="button" aria-label={t('scene.poke')} onClick={s.onPoke} className="absolute rounded-[40%] outline-none focus-visible:ring-2 focus-visible:ring-surface" style={box(L.poke)} />

      {/* Фраза мопса — на стене, по буквам. */}
      <p
        aria-live="polite"
        className="pointer-events-none absolute text-center font-bold leading-snug"
        style={{
          left: pct(L.phrase[0], w),
          top: pct(L.phrase[1], h),
          width: pct(L.phrase[2], w),
          fontSize: `${L.size.phrase}cqw`,
          color: dark ? 'rgb(var(--surface) / 0.92)' : 'rgb(var(--ink) / 0.86)'
        }}
      >
        <Typed key={s.said} text={s.line} delay={s.said === 0 ? 0.7 : 0.05} still={still} />
      </p>

      {/* Магнитофон. */}
      {L.place.boombox ? (
        <button
          type="button"
          aria-label={t('scene.music')}
          aria-pressed={s.music}
          onClick={s.onMusic}
          className="absolute rounded-[6px] outline-none focus-visible:ring-2 focus-visible:ring-surface"
          style={box(moveBox(L.place.boombox, [300, 426, 60, 34]))}
        />
      ) : null}

      {/* Подпись портрета по нажатию. */}
      {shown ? (
        <Caption
          text={shown.title}
          at={((L.hall[shownAt]?.x ?? 0) + 20 * L.hallScale) / w}
          top={pct((L.hall[shownAt]?.y ?? 30) + (shown.name.length > 10 && shown.name.includes(' ') ? 80 : 70) * L.hallScale, h)}
          size={`${L.size.tip}cqw`}
        />
      ) : null}

      {/* Предметы-ссылки: весь предмет нажимается, надпись — вдоль него. */}
      {s.links.map((link) => {
        const hit = HITS[link.kind];
        const p = L.place[hit.item];
        if (p === null) return null;
        const b = moveBox(p, hit.box);
        const [ax, ay] = move(p, hit.at[0], hit.at[1]);
        const shift = hit.start ? 'translate(0,-50%)' : 'translate(-50%,-50%)';
        return (
          <Link
            key={link.kind}
            href={link.href}
            data-kind={link.kind}
            aria-label={link.line ? `${link.label}: ${link.line}` : link.label}
            className="absolute rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-ink"
            style={box(b)}
          >
            <span
              className="gs-label absolute whitespace-nowrap font-extrabold lowercase tracking-[0.06em]"
              style={
                {
                  left: pct(ax - b[0], b[2]),
                  top: pct(ay - b[1], b[3]),
                  color: labelColor(hit.on),
                  fontSize: `${L.size.label[link.kind]}cqw`,
                  // Сдвиг — переменной: строчный `transform` перебил бы рост при наведении.
                  '--at': shift
                } as React.CSSProperties
              }
            >
              {link.label}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function GymScene({
  mood,
  showcase,
  board,
  goal,
  links,
  speech,
  pokes,
  pugTitle,
  sceneLabel,
  food,
  trained = null,
  legends
}: {
  mood: Mood;
  /** Упражнение дня или отдых. */
  showcase: Showcase | 'rest';
  /** Доска: дни недели, план смотрящего и кто из троих в какой день качается. */
  board: BoardRow[];
  goal: string;
  links: SceneLink[];
  speech: string;
  /** Что мопс огрызается, когда в него тыкают: по строке на тычок, по кругу. */
  pokes: string[];
  pugTitle: string;
  sceneLabel: string;
  /** Что съедено сегодня — группами, без повторов. */
  food: FridgeGroup[];
  /** Сегодняшняя тренировка, если записана и закончена. */
  trained?: Trained | null;
  legends: LegendWords[];
}) {
  const still = Boolean(useReducedMotion());
  const [sky, setSky] = useState<Sky | null>(null);
  const [said, setSaid] = useState(0);
  const [music, setMusic] = useState(false);
  const [legend, setLegend] = useState<Legend | null>(null);

  // Погода — после отрисовки, своим запросом: рендер в чужой API не ходит.
  // В разработке её можно задать адресом (`?sky=thunder`): ждать грозы над
  // Цюрихом, чтобы проверить окно, — долго. На проде — только настоящая.
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      const forced = new URLSearchParams(window.location.search).get('sky');
      if (forced) {
        setSky({ condition: forced as Condition, wind: 25 });
        return;
      }
    }
    let gone = false;
    fetch('/api/gym/sky', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { sky?: Sky | null } | null) => {
        if (!gone && data?.sky) setSky(data.sky);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);

  // Подпись портрета по нажатию держится три секунды: на телефоне нет наведения.
  useEffect(() => {
    if (!legend) return;
    const timer = setTimeout(() => setLegend(null), 3200);
    return () => clearTimeout(timer);
  }, [legend]);

  const shared: Shared = {
    mood,
    still,
    look: skyLook(sky),
    showcase,
    board,
    goal,
    links,
    line: said === 0 ? speech : (pokes[(said - 1) % Math.max(1, pokes.length)] ?? speech),
    said,
    music,
    legend,
    legends,
    food,
    trained,
    pugTitle,
    sceneLabel,
    onPoke: () => setSaid((n) => n + 1),
    onMusic: () => setMusic((on) => !on),
    onLegend: (id) => setLegend((current) => (current === id ? null : id))
  };

  // Обе раскладки в разметке, видна одна — по ширине экрана. Спрятанная не
  // рисуется и не считает кадров: мопс засыпает, когда его не видно.
  return (
    <>
      <div className="hidden sm:block">
        <Basement L={WIDE} {...shared} />
      </div>
      <div className="sm:hidden">
        <Basement L={TALL} {...shared} />
      </div>
    </>
  );
}
