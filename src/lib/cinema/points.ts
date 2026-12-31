/**
 * Баллы ленты — тихие сигналы, как в тиктоке и рилсах: человек ничего не
 * нажал, а лента всё равно видит, зашло или нет (NellleT, 31 декабря 2026).
 *
 *   смахнул быстро и ничего не тронул   −1
 *   посмотрел как обычно                 0
 *   задержался надолго                  +1
 *   тронул — звук, описание, паузу       +1 за каждое, вместе не больше +2
 *   тронул и быстро ушёл                 без минуса: решил быстро — это нормально
 *
 * «Быстро» и «долго» — относительно темпа самого человека (`paceOf`): один
 * читает карточку восемь секунд, другой за полторы понимает всё, и общая
 * граница одному ставила бы минусы за обычное чтение, другому — никогда.
 *
 * Баллы одного тайтла складываются и живут в `cinema_marks.reaction` кодами
 * ниже — той же строкой, что «зашло» и «мимо», без миграции: база одна на
 * троих. Явное сильнее тихого: «зашло», «не зашло», «мимо», оценку, «хочу» и
 * «смотрел» баллы не трогают (`addPoints`).
 *
 * Чистый модуль без импортов: им считают и браузер (`Feed.tsx`), и сервер
 * (`catalog.ts`), и движок, и стенд.
 */

/** Код в базе → баллы. */
export const POINTS = { pass2: -2, pass: -1, seen: 0, look: 1, look2: 2 } as const;
export type Silent = keyof typeof POINTS;
export type Explicit = 'like' | 'dislike' | 'skip';
export type Reaction = Explicit | Silent;

const CODES: Record<number, Silent> = { [-2]: 'pass2', [-1]: 'pass', 0: 'seen', 1: 'look', 2: 'look2' };

export const isSilent = (r: string | null | undefined): r is Silent => typeof r === 'string' && Object.hasOwn(POINTS, r);

/** Меньше — пролистнул насквозь, к карточке ниже: не увидел, значит и не отверг. */
export const BLINK_MS = 400;
/** Темп, пока своего нет: медиана живой ленты за первые дни. */
export const DEFAULT_PACE_MS = 3000;
/** Дольше — телефон отложили или отошли от стола: это уже не интерес. */
export const IDLE_MS = 5 * 60_000;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Темп человека — медиана последних карточек; пока их мало — ближе к обычному. */
export function paceOf(times: readonly number[], start: number = DEFAULT_PACE_MS): number {
  const last = times.slice(-20);
  while (last.length < 7) last.push(start);
  last.sort((a, b) => a - b);
  return last[last.length >> 1];
}

/** Быстрее этого — смахнул. */
export const quickOf = (pace: number) => clamp(pace * 0.6, 1000, 2500);
/** Дольше этого — задержался. */
export const slowOf = (pace: number) => clamp(pace * 2.5, 6000, 25_000);

/**
 * Сколько баллов карточке за один показ. `touches` — сколько разного человек
 * на ней тронул: звук, описание, паузу, окно оценки, вернулся к ней.
 */
export function judge(ms: number, touches: number, pace: number = DEFAULT_PACE_MS): number {
  if (touches === 0 && ms >= BLINK_MS && ms < quickOf(pace)) return -1;
  const long = ms > slowOf(pace) && ms < IDLE_MS ? 1 : 0;
  return Math.min(2, long + touches);
}

/** Прибавить баллы к тому, что уже стоит. Явное — не трогать. */
export function addPoints(before: string | null | undefined, points: number): Reaction {
  if (before === 'like' || before === 'dislike' || before === 'skip') return before;
  const now = isSilent(before) ? POINTS[before] : 0;
  return CODES[clamp(now + Math.round(points), -2, 2)];
}
