import type { Frame } from '@/components/gym/pug-parts';

/**
 * Лицо мопса-киношника по оценке: кадр для `RatingPug`.
 *
 * Настроение `m` ∈ [0, 1] — оценка 1…10, сжатая в отрезок. Выражение не
 * переключается, а течёт: шесть опорных лиц (отвращение, «ну такое», скука,
 * «норм», восторг, кайф) и между ними — линейно по каждой черте. Само `m`
 * `RatingPug` ведёт к цели плавно, поэтому с 1 на 10 мопс проходит все лица,
 * а не прыгает.
 *
 * Координаты — головы анфас (`HeadFront`): начало между глаз, глаза в
 * (±16, −4), рот от 22.4 вниз.
 */

type Face = {
  /** Верхнее веко: доля закрытия глаза, и наклон к переносице (+ — злее). */
  lid: number;
  tilt: number;
  /** Нижнее веко: щёки подпирают глаз — на отвращении и на улыбке. */
  low: number;
  /** Брови по y: снаружи, середина, у переносицы — левая и правая. */
  bl: [number, number, number];
  br: [number, number, number];
  /** Рот: уголки по y и середина каждой половинки «ω» (ниже уголков — улыбка). */
  yl: number;
  yr: number;
  dip: number;
  tongue: number;
  tint: number;
  blush: number;
  /** Глаза закрыты от кайфа: дуги «^». */
  bliss: number;
  /** Голова: наклон в градусах и сдвиг вниз; уши — поворот. */
  rot: number;
  dy: number;
  ear: number;
  /** Сигара в углу рта: наклон в градусах сверх обычного (+ — обвисла). */
  cig: number;
};

/** Опорные лица по оценке. 1 — фу, 3 — ну такое, 5–6 — скука, 8 — норм, 9 — восторг, 10 — кайф. */
const KEYS: [number, Face][] = [
  [0, { lid: 0.42, tilt: 4, low: 0.42, bl: [-18, -15, -9], br: [-21, -24.5, -17], yl: 24, yr: 29.6, dip: 22, tongue: 0, tint: 1, blush: 0, bliss: 0, rot: -7, dy: 2, ear: -9, cig: 20 }],
  [0.22, { lid: 0.36, tilt: 2.4, low: 0.18, bl: [-16.5, -16.5, -12], br: [-16.5, -16.5, -12], yl: 28.2, yr: 28.2, dip: 23, tongue: 0, tint: 0.25, blush: 0, bliss: 0, rot: -3, dy: 1, ear: -4, cig: 10 }],
  [0.5, { lid: 0.46, tilt: 0, low: 0.06, bl: [-15.5, -16.5, -15.5], br: [-15.5, -16.5, -15.5], yl: 25.6, yr: 25.6, dip: 25, tongue: 0, tint: 0, blush: 0, bliss: 0, rot: 0, dy: 0, ear: 0, cig: 4 }],
  [0.75, { lid: 0.1, tilt: -1, low: 0.12, bl: [-16, -21, -17], br: [-16, -21, -17], yl: 23.8, yr: 23.8, dip: 27.6, tongue: 0, tint: 0, blush: 0.2, bliss: 0, rot: 2, dy: -0.5, ear: 3, cig: -5 }],
  [0.9, { lid: 0, tilt: 0, low: 0.2, bl: [-17, -23.5, -18.5], br: [-17, -23.5, -18.5], yl: 23, yr: 23, dip: 29.2, tongue: 0.2, tint: 0, blush: 0.5, bliss: 0, rot: 3, dy: -1, ear: 5, cig: -9 }],
  [1, { lid: 1, tilt: 0, low: 0.32, bl: [-17.5, -24.5, -19.5], br: [-17.5, -24.5, -19.5], yl: 22.4, yr: 22.4, dip: 30.4, tongue: 1, tint: 0, blush: 1, bliss: 1, rot: 5, dy: -1.5, ear: 7, cig: -13 }]
];

/** Оценка 1…10 → настроение; без оценки — спокойное любопытство, чуть выше скуки. */
export const moodOf = (rating: number | null) => (rating === null ? 0.6 : Math.min(1, Math.max(0, (rating - 1) / 9)));

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const frac = (x: number) => x - Math.floor(x);
const n2 = (x: number) => String(Math.round(x * 100) / 100);

function faceAt(m: number): Face {
  let i = 0;
  while (i < KEYS.length - 2 && m > KEYS[i + 1][0]) i++;
  const [m0, a] = KEYS[i];
  const [m1, b] = KEYS[i + 1];
  const k = clamp((m - m0) / (m1 - m0), 0, 1);
  const mix3 = (x: [number, number, number], y: [number, number, number]): [number, number, number] => [lerp(x[0], y[0], k), lerp(x[1], y[1], k), lerp(x[2], y[2], k)];
  return {
    lid: lerp(a.lid, b.lid, k),
    tilt: lerp(a.tilt, b.tilt, k),
    low: lerp(a.low, b.low, k),
    bl: mix3(a.bl, b.bl),
    br: mix3(a.br, b.br),
    yl: lerp(a.yl, b.yl, k),
    yr: lerp(a.yr, b.yr, k),
    dip: lerp(a.dip, b.dip, k),
    tongue: lerp(a.tongue, b.tongue, k),
    tint: lerp(a.tint, b.tint, k),
    blush: lerp(a.blush, b.blush, k),
    bliss: lerp(a.bliss, b.bliss, k),
    rot: lerp(a.rot, b.rot, k),
    dy: lerp(a.dy, b.dy, k),
    ear: lerp(a.ear, b.ear, k),
    cig: lerp(a.cig, b.cig, k)
  };
}

/** Верхнее веко одного глаза: прямоугольник над глазом, низ — дугой; режется кругом глаза. */
function lidPath(cx: number, close: number, tilt: number) {
  const s = Math.sign(cx);
  const inner = cx - s * 12.5;
  const outer = cx + s * 12.5;
  const edge = -16.4 + 25 * close;
  return `M${n2(outer)} -18L${n2(inner)} -18L${n2(inner)} ${n2(edge + tilt)}Q${n2(cx)} ${n2(edge + 2.6)} ${n2(outer)} ${n2(edge - tilt * 0.5)}Z`;
}

/** Нижнее веко: снизу вверх, верх — дугой вниз, как подпёртая щекой кожа. */
function lowPath(cx: number, raise: number) {
  const edge = 7.6 - 11 * raise;
  return `M${n2(cx - 12.5)} 9L${n2(cx + 12.5)} 9L${n2(cx + 12.5)} ${n2(edge)}Q${n2(cx)} ${n2(edge - 2.4)} ${n2(cx - 12.5)} ${n2(edge)}Z`;
}

function browPath(side: -1 | 1, [o, c, i]: [number, number, number]) {
  return `M${side * 25} ${n2(o)}Q${side * 16} ${n2(c)} ${side * 8} ${n2(i)}`;
}

/**
 * Кадр: черты по настроению плюс живость поверх — дыхание, моргание, на
 * отвращении мопс время от времени мотает головой «нет», на кайфе
 * покачивается и над ним всплывают сердечки. `still` — без живости
 * (`prefers-reduced-motion`): одно лицо, ничего не двигается само.
 */
export function moodFrame(m: number, t: number, still: boolean): Frame {
  const f = faceAt(m);
  const life = still ? 0 : 1;
  const breath = life * 0.6 * Math.sin(t * 1.8);
  // «Нет» головой: раз в три с половиной секунды, полсекунды, только на отвращении.
  const tau = frac(t / 3.5) * 3.5;
  const shake = life * smooth(0.2, 0.02, m) * (tau < 0.56 ? 4 * Math.sin(tau * 2 * Math.PI * 4) * Math.sin((Math.PI * tau) / 0.56) : 0);
  const sway = life * smooth(0.85, 1, m) * Math.sin(t * 2.4) * 3.5;
  const blink = life > 0 && f.lid < 0.6 && f.bliss < 0.1 && (frac(t / 4.1) < 0.035 || frac((t + 1.7) / 6.3) < 0.025);
  const close = blink ? 1 : f.lid;
  const earWiggle = life * 1.4 * Math.sin(t * 2.1);

  const frame: Frame = new Map<string, Record<string, string>>([
    ['headM', { transform: `translate(0 ${n2(f.dy + breath)}) rotate(${n2(f.rot + shake + sway)} 0 40)` }],
    ['lidML', { d: lidPath(-16, close, f.tilt) }],
    ['lidMR', { d: lidPath(16, close, f.tilt) }],
    ['lowML', { d: lowPath(-16, f.low) }],
    ['lowMR', { d: lowPath(16, f.low) }],
    ['blissM', { opacity: n2(smooth(0.55, 1, f.bliss)) }],
    ['browML', { d: browPath(-1, f.bl) }],
    ['browMR', { d: browPath(1, f.br) }],
    ['mouthM', { d: `M0 18.6V22.4M-14 ${n2(f.yl)}Q-7 ${n2(f.dip)} 0 22.4Q7 ${n2(f.dip)} 14 ${n2(f.yr)}` }],
    ['tongueF', { opacity: n2(f.tongue) }],
    ['tintM', { opacity: n2(f.tint) }],
    ['blushM', { opacity: n2(f.blush) }],
    ['earL', { transform: `rotate(${n2(f.ear + earWiggle)} -14 -36)` }],
    ['earR', { transform: `rotate(${n2(-f.ear - earWiggle)} 14 -36)` }],
    // Части головы зала, которые здесь не нужны: своё веко, пот.
    ['lidF', { opacity: '0' }],
    ['blinkF', { opacity: '0' }],
    ['sweatF', { opacity: '0' }]
  ]);

  // Сигара — из правого угла рта, как на фото киношника: ходит вместе с уголком,
  // на отвращении обвисает, на кайфе задрана. Дымок с кончика всплывает и тает.
  frame.set('cigarM', { transform: `translate(12.5 ${n2(f.yr - 0.6)}) rotate(${n2(-26 + f.cig + life * 1.2 * Math.sin(t * 1.3))})` });
  for (const [k, phase] of [[1, 0], [2, 0.5]] as const) {
    const c = still ? 0.4 : frac(t / 3.2 + phase);
    frame.set(`smoke${k}`, {
      opacity: n2(0.55 * Math.min(1, c * 4, (1 - c) * 1.6)),
      transform: `translate(${n2(Math.sin(c * 5 + k) * 1.5)} ${n2(-c * 12)})`
    });
  }

  // Сердечки над головой на кайфе: всплывают и тают, два вразнобой.
  const love = smooth(0.9, 1, m);
  for (const [k, phase] of [[1, 0], [2, 0.5]] as const) {
    const c = still ? 0.5 : frac(t / 2.2 + phase);
    frame.set(`heart${k}`, {
      opacity: n2(love * Math.min(1, c * 5, (1 - c) * 2.5)),
      transform: `translate(0 ${n2(-c * 14)})`
    });
  }
  return frame;
}
