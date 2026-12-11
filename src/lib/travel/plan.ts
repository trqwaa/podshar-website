import 'server-only';

import { zurichAt } from '@/lib/calendar/events';
import { dayKey, shiftDay, ZONE } from '@/lib/calendar/scales';
import { journeys } from '@/lib/sbb';
import type { Journey, Station } from '@/lib/types';

/**
 * Три вопроса к расписанию поверх `lib/sbb.ts`: «на каком успеваю», «кто
 * первый» и «когда последний». Сам SBB тут не вызывается напрямую — всё идёт
 * через `journeys`, а значит через тот же кеш Next, тот же потолок по времени
 * и тот же разбор ответа, что у поиска на странице. Одинаковый запрос от
 * календаря, страницы и мопса — один поход наружу на десять минут.
 */

/**
 * Пересадка дольше часа — это ночёвка на вокзале, а не поездка.
 *
 * Замерено 11 декабря 2026: в 00:08 из Zürich HB в Bern SBB предлагает
 * «поездку» с приездом в 05:53 — человек едет до Олтена и сидит там до утра.
 * Формально это последний поезд, по-человечески — нет.
 */
const OVERNIGHT_MS = 60 * 60_000;

function overnight(journey: Journey): boolean {
  for (let i = 1; i < journey.legs.length; i++) {
    if (journey.legs[i].departs - journey.legs[i - 1].arrives >= OVERNIGHT_MS) return true;
  }
  return false;
}

/**
 * Последняя поездка, которая привозит не позже `by`.
 *
 * SBB в режиме «прибыть к» отдаёт несколько поездок, приходящих до этого
 * часа; берём ту, что **выезжает позже всех** — это и есть ответ на «когда
 * выезжать»: раньше можно, позже уже опоздал. При равном выезде — та, что
 * приходит раньше.
 */
export async function catchBy(from: string, to: string, by: Date): Promise<Journey | null> {
  const list = await journeys({ from, to, when: by, arriving: true });
  const fits = list.filter((j) => j.arrives <= by.getTime() && !overnight(j));
  fits.sort((a, b) => b.departs - a.departs || a.arrives - b.arrives);
  return fits[0] ?? null;
}

/** Ближайшая поездка, если выйти прямо сейчас: первая, что ещё не ушла. */
export async function leaveNow(from: string, to: string, now = Date.now()): Promise<Journey | null> {
  const list = await journeys({ from, to });
  return list.find((j) => j.departs + j.delay * 60_000 > now && !overnight(j)) ?? null;
}

/**
 * Какая ночь сейчас «сегодняшняя».
 *
 * До четырёх утра это ещё вчерашняя ночь: в половине второго «последний
 * сегодня» — это тот, что ушёл (или не ушёл) в час, а не завтрашний вечерний.
 */
export function serviceNight(now = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hour12: false }).format(now)
  );
  const today = dayKey(now);
  return hour < 4 ? shiftDay(today, -1) : today;
}

export type LastTrain = {
  journey: Journey;
  /**
   * Последний ушёл позже половины третьего — значит, это ночные линии и
   * ходят они до утра. В Цюрихе так в ночь на субботу и на воскресенье
   * (SN-линии); «последний в 03:40» там честнее сказать «ночные до утра».
   */
  allNight: boolean;
};

/**
 * Последняя поездка ночи `night` (цюрихский день, вечер которого считаем).
 *
 * Спрашиваем SBB «прибыть к 04:00 следующего утра»: в этом режиме он отдаёт
 * последние поездки перед этим часом, то есть ровно хвост расписания. Поиск
 * «выехать после 23:00» для частых маршрутов в шестнадцать строк до конца
 * ночи не дотягивается. Проверено 11 декабря 2026: Zürich HB → Bern —
 * 00:02, Zürich HB → Oerlikon — трамвай в 01:10, в ночь на субботу — SN до утра.
 */
export async function lastTrain(from: string, to: string, night: string): Promise<LastTrain | null> {
  const cutoff = zurichAt(shiftDay(night, 1), '04:00');
  const list = await journeys({ from, to, when: cutoff, arriving: true });
  // Не раньше полудня этого дня: если весь хвост пришёлся на день раньше,
  // это не «последний этой ночью», а дыра в расписании.
  const noon = zurichAt(night, '12:00').getTime();
  const fits = list.filter((j) => j.arrives <= cutoff.getTime() && j.departs >= noon && !overnight(j));
  fits.sort((a, b) => b.departs - a.departs || a.arrives - b.arrives);
  const last = fits[0];
  if (!last) return null;
  return { journey: last, allNight: last.departs >= zurichAt(shiftDay(night, 1), '02:30').getTime() };
}

export type Person = { id: string; name: string; station: Station | null };

export type Runner = {
  id: string;
  name: string;
  /**
   * `ok` — есть поезд; `there` — живёт у этой станции, ехать некуда;
   * `noStation` — своей станции не задал; `none` — SBB ничего не нашли;
   * `failed` — SBB не ответили.
   */
  state: 'ok' | 'there' | 'noStation' | 'none' | 'failed';
  station: Station | null;
  journey: Journey | null;
};

/**
 * Кто первый доедет: каждый из троих — из дома к станции события.
 *
 * До начала у каждого берётся последний поезд, на котором он ещё успевает
 * (`catchBy`): все целятся в одно время, а первым оказывается тот, чей поезд
 * приходит раньше, — он и будет ждать остальных. Если событие уже идёт,
 * успевать не к чему, и считается «если выйти сейчас» (`leaveNow`).
 *
 * Порядок: кто уже на месте, потом по времени приезда, потом те, кого
 * посчитать не вышло.
 */
export async function race(people: Person[], to: Station, startsAt: Date, now = Date.now()): Promise<Runner[]> {
  const started = startsAt.getTime() <= now;

  const runners = await Promise.all(
    people.map(async (person): Promise<Runner> => {
      const base = { id: person.id, name: person.name, station: person.station, journey: null };
      if (!person.station) return { ...base, state: 'noStation' };
      if (person.station.id === to.id) return { ...base, state: 'there' };
      try {
        const journey = started
          ? await leaveNow(person.station.id, to.id, now)
          : await catchBy(person.station.id, to.id, startsAt);
        return journey ? { ...base, state: 'ok', journey } : { ...base, state: 'none' };
      } catch (error) {
        console.warn('[podshar] SBB не ответили на «кто первый»:', error instanceof Error ? error.message : error);
        return { ...base, state: 'failed' };
      }
    })
  );

  const rank = (r: Runner) => (r.state === 'there' ? 0 : r.state === 'ok' ? 1 : 2);
  return runners.sort(
    (a, b) => rank(a) - rank(b) || (a.journey && b.journey ? a.journey.arrives - b.journey.arrives : 0)
  );
}
