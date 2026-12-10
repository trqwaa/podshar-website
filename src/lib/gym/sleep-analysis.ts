/**
 * Разбор сна для мопса-тренера (1.59): не список ночей, а то, что из него
 * следует. До этого мопс видел норму и строчки «лёг — встал — часы» и сам
 * складывал в уме, а фазы с часов до него вообще не доезжали.
 *
 * Что считается и почему именно это:
 * - **последняя ночь** — о ней спрашивают чаще всего, и от неё зависит
 *   сегодняшняя тренировка;
 * - **недосып за неделю** — сумма нехватки до нижней границы нормы: среднее
 *   прячет две ночи по пять часов за тремя по девять;
 * - **ритм** — разброс отбоя и подъёма. Для подростка ровный режим важнее
 *   лишнего получаса, и это единственное, что правится одной привычкой;
 * - **социальный джетлаг** — середина сна в выходные против будней. Отоспаться
 *   в субботу до обеда значит сбить себе понедельник;
 * - **фазы** — только по ночам с часов и с оговоркой: браслет фазы угадывает,
 *   доверять стоит средним, а не одной ночи;
 * - **сон и тренировки** — ночи перед днём тренировки против остальных.
 *
 * Текст по-английски: это ответ инструмента для модели, а не подпись на
 * экране. Без `server-only` и без импортов — проверяется прямо из node.
 */

export type NightIn = {
  id?: string;
  night: string;
  bedAt: number;
  wakeAt: number;
  minutes: number;
  deep: number | null;
  rem: number | null;
  source?: string;
};

export type Norm = { low: number; high: number; short: number; long: number };

const ZONE = 'Europe/Zurich';
const HM = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Минуты суток по Цюриху; `pivot` — с какого часа считать «ещё вчера» (отбой после полуночи — это 25:00, а не 01:00). */
function minutesOf(at: number, pivot: number): number {
  const [h, m] = HM.format(at).split(':').map(Number);
  const v = h * 60 + m;
  return v < pivot ? v + 1440 : v;
}

const clockOf = (minutes: number) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const h1 = (minutes: number) => (minutes / 60).toFixed(1);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

function shift(day: string, by: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
/** 0 — понедельник. */
const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const bedOf = (n: NightIn) => minutesOf(n.bedAt, 12 * 60);
const wakeOf = (n: NightIn) => minutesOf(n.wakeAt, 0);
const midOf = (n: NightIn) => minutesOf(n.bedAt + (n.wakeAt - n.bedAt) / 2, 12 * 60);
/** Сколько не спал между «уснул» и «встал»: часы вычитают пробуждения, ручная запись — нет. */
const awakeOf = (n: NightIn) => Math.max(0, Math.round((n.wakeAt - n.bedAt) / 60_000) - n.minutes);

export type SleepInput = {
  /** Ночи за четыре недели, в любом порядке; `night` — дата подъёма. */
  nights: NightIn[];
  today: string;
  norm: Norm;
  /** Дни (по Цюриху), когда была законченная тренировка. */
  trainedDays?: string[];
  /** Что стоит в плане на сегодня, словами; пусто — отдых. */
  todayPlan?: string | null;
};

/** Одна строка для сводки дневника на страницах зала: коротко, она едет с каждым вопросом. */
export function sleepBrief({ nights, today, norm }: SleepInput): string {
  const week = nights.filter((n) => n.night > shift(today, -7) && n.night <= today);
  if (!week.length) return 'sleep not logged this week';
  const last = [...nights].sort((a, b) => b.night.localeCompare(a.night))[0];
  const debt = week.reduce((s, n) => s + Math.max(0, norm.low * 60 - n.minutes), 0);
  const beds = week.map(bedOf);
  return (
    `sleep: last night ${last.night === today ? '' : `(woke ${last.night}) `}${h1(last.minutes)} h; ` +
    `7-night average ${h1(mean(week.map((n) => n.minutes)))} h over ${week.length} nights, ` +
    `${h1(debt)} h short of their ${norm.low} h minimum in total` +
    (beds.length >= 3 ? `, bedtime ${clockOf(mean(beds))} ± ${Math.round(sd(beds))} min` : '') +
    ' (gym_diary sleep has the full analysis)'
  );
}

/** Полный разбор для `gym_diary` → `sleep`. */
export function sleepAnalysis({ nights, today, norm, trainedDays = [], todayPlan = null }: SleepInput): string {
  const all = nights.filter((n) => n.night <= today).sort((a, b) => b.night.localeCompare(a.night));
  const out: string[] = [
    `Norm for their age: ${norm.low}–${norm.high} h asleep; under ${norm.short} h is a short night, over ${norm.long} h is too long.`
  ];
  if (!all.length) {
    out.push('No nights logged in the last four weeks. Nothing to analyse — say so, and suggest logging (by hand, CSV, or the iPhone shortcut).');
    return out.join('\n');
  }

  const trained = new Set(trainedDays);
  const inLast = (days: number, from = 0) => all.filter((n) => n.night <= shift(today, -from) && n.night > shift(today, -from - days));
  const week = inLast(7);
  const before = inLast(7, 7);
  const month = inLast(28);

  // ── последняя ночь ──
  const last = all[0];
  const gap = last.minutes - norm.low * 60;
  const lastBits = [
    `Last night${last.night === today ? '' : ` logged (woke ${last.night}, not today — today's night is not in yet)`}: ` +
      `${h1(last.minutes)} h asleep, fell asleep ${clockOf(bedOf(last))}, up ${clockOf(wakeOf(last))}` +
      (gap < 0 ? ` — ${h1(-gap)} h under their minimum` : last.minutes > norm.long * 60 ? ' — longer than the norm' : ' — within the norm')
  ];
  if (awakeOf(last) >= 20) lastBits.push(`awake ${awakeOf(last)} min during the night`);
  if (last.deep !== null && last.rem !== null && last.minutes > 0)
    lastBits.push(`deep ${last.deep} min (${Math.round((last.deep / last.minutes) * 100)}%), REM ${last.rem} min (${Math.round((last.rem / last.minutes) * 100)}%)`);
  out.push(lastBits.join('; ') + '.');

  // ── неделя: среднее, недосып, тренд ──
  if (week.length) {
    const avg = mean(week.map((n) => n.minutes));
    const debt = week.reduce((s, n) => s + Math.max(0, norm.low * 60 - n.minutes), 0);
    const short = week.filter((n) => n.minutes < norm.short * 60).length;
    const long = week.filter((n) => n.minutes > norm.long * 60).length;
    let line =
      `Last 7 days: ${week.length} of 7 nights logged, average ${h1(avg)} h; ` +
      `sleep debt ${h1(debt)} h below the ${norm.low} h minimum (summed night by night, so long nights do not cancel short ones)` +
      `; ${short} short night${short === 1 ? '' : 's'}` +
      (long ? `, ${long} too long` : '');
    if (before.length >= 3) {
      const diff = avg - mean(before.map((n) => n.minutes));
      line += `. The 7 days before: ${h1(mean(before.map((n) => n.minutes)))} h — ${Math.abs(diff) < 15 ? 'about the same' : diff > 0 ? `up ${h1(diff)} h` : `down ${h1(-diff)} h`}`;
    }
    if (month.length >= 10) line += `. Four-week average ${h1(mean(month.map((n) => n.minutes)))} h over ${month.length} nights`;
    out.push(line + '.');
  }

  // ── ритм ──
  const rhythm = month.length >= 4 ? month : week;
  if (rhythm.length >= 3) {
    const beds = rhythm.map(bedOf);
    const wakes = rhythm.map(wakeOf);
    const spread = sd(beds);
    out.push(
      `Rhythm (${rhythm.length} nights): falls asleep ${clockOf(mean(beds))} ± ${Math.round(spread)} min, up ${clockOf(mean(wakes))} ± ${Math.round(sd(wakes))} min` +
        `; latest ${clockOf(Math.max(...beds))}, earliest ${clockOf(Math.min(...beds))}. ` +
        (spread <= 30 ? 'Steady.' : spread <= 60 ? 'Somewhat irregular.' : spread <= 90 ? 'Irregular.' : 'Chaotic — this matters more than any single short night.')
    );
    // Выходные — ночи, после которых суббота и воскресенье.
    const free = rhythm.filter((n) => weekday(n.night) >= 5);
    const school = rhythm.filter((n) => weekday(n.night) < 5);
    if (free.length >= 2 && school.length >= 3) {
      const jet = mean(free.map(midOf)) - mean(school.map(midOf));
      const extra = mean(free.map((n) => n.minutes)) - mean(school.map((n) => n.minutes));
      out.push(
        `Weekends vs weekdays: mid-sleep ${clockOf(mean(free.map(midOf)))} vs ${clockOf(mean(school.map(midOf)))} — ` +
          `social jetlag ${h1(Math.abs(jet))} h${Math.abs(jet) >= 120 ? ' (big: Monday feels like a flight east)' : Math.abs(jet) >= 60 ? ' (noticeable)' : ' (fine)'}` +
          `; they sleep ${h1(Math.abs(extra))} h ${extra >= 0 ? 'more' : 'less'} on weekends` +
          (extra >= 90 ? ', which means they are catching up on a weekday debt' : '') +
          '.'
      );
    }
  }

  // ── фазы ──
  const staged = month.filter((n) => n.deep !== null && n.rem !== null && n.minutes > 0);
  if (staged.length) {
    const deep = mean(staged.map((n) => n.deep! / n.minutes)) * 100;
    const rem = mean(staged.map((n) => n.rem! / n.minutes)) * 100;
    out.push(
      `Phases from the watch (${staged.length} night${staged.length === 1 ? '' : 's'}): deep ${Math.round(deep)}% on average, REM ${Math.round(rem)}%. ` +
        'Typical for a healthy young sleeper: deep about 15–25%, REM about 20–25%. ' +
        'Wrist trackers guess phases from movement and pulse — read averages and trends, never one night, and never call it a disorder.'
    );
  } else {
    out.push('No sleep phases: these nights were typed in or came without stages. Do not talk about deep or REM sleep for them.');
  }

  // ── сон и тренировки ──
  if (trained.size) {
    const pre = month.filter((n) => trained.has(n.night));
    const rest = month.filter((n) => !trained.has(n.night));
    if (pre.length >= 2 && rest.length >= 2) {
      out.push(
        `Before workout days they slept ${h1(mean(pre.map((n) => n.minutes)))} h on average (${pre.length} nights), ` +
          `before other days ${h1(mean(rest.map((n) => n.minutes)))} h (${rest.length}).`
      );
    }
  }
  if (todayPlan !== null) {
    const lastIsToday = last.night === today;
    out.push(
      todayPlan
        ? `Today's plan: ${todayPlan}.${lastIsToday && last.minutes < norm.short * 60 ? ' After a short night: train, but no max attempts — keep the weights, drop a set if it feels heavy, warm up longer.' : ''}`
        : 'Today is a rest day in the plan.'
    );
  }

  // ── ночи по одной ──
  const listed = all.filter((n) => n.night > shift(today, -14));
  out.push(
    `Nights, newest first:\n${listed
      .map(
        (n) =>
          `- ${n.id ? `[${n.id}] ` : ''}woke ${n.night} (${WEEKDAYS[weekday(n.night)]}): asleep ${clockOf(bedOf(n))}, up ${clockOf(wakeOf(n))} — ${h1(n.minutes)} h` +
          (n.deep !== null && n.rem !== null ? `, deep ${n.deep} min, REM ${n.rem} min` : '') +
          (awakeOf(n) >= 20 ? `, ${awakeOf(n)} min awake` : '') +
          (trained.has(n.night) ? ', trained that day' : '') +
          (n.source === 'health' ? ' (from Apple Health)' : n.source && n.source !== 'manual' ? ` (from ${n.source})` : '')
      )
      .join('\n')}`
  );
  const missing = 14 - listed.length;
  if (missing > 0) out.push(`${missing} of the last 14 nights are not logged — say the picture is partial, do not fill them in.`);
  return out.join('\n');
}
