import 'server-only';

import type Anthropic from '@anthropic-ai/sdk';

import { rangeEvents, zurichAt } from '@/lib/calendar/events';
import { ZONE, dayKey, shiftDay, visibleDays } from '@/lib/calendar/scales';
import { journeys } from '@/lib/sbb';
import { boardNotes } from '@/lib/todos/board';
import { eventExtras } from '@/lib/calendar/extras';
import { lastTrain, race, serviceNight } from '@/lib/travel/plan';
import { resolvePlace, type Member, type Resolved } from '@/lib/travel/resolve';
import { everyone } from '@/lib/travel/saved';
import { upcomingTrips } from '@/lib/travel/trip';
import type { Journey } from '@/lib/types';
import { getWeather } from '@/lib/weather';

/**
 * Как мопс узнаёт, что у людей в календаре и на доске.
 *
 * Отдельный модуль, и отдельный он по одной причине: **эти данные не должны
 * попасть в бриф**. Бриф кешируется целиком и одинаков на каждом ходу — это вся
 * экономия фичи, кешированное чтение стоит десятую часть. Стоит дописать туда
 * что-то, меняющееся от запроса к запросу, и кеш перестаёт совпадать, цена
 * втрое, а мопс вдобавок начинает пересказывать вчерашний список как сегодняшний.
 * Поэтому данные приходят **ответом инструмента**, то есть в `messages`, уже за
 * точкой кеширования, и живут ровно один разговор.
 *
 * Второе, ради чего это здесь: личный список. Записки бывают общие и личные, и
 * выбирает их `boardNotes` **по человеку из сессии** — идентификатор приходит с
 * сервера, а не из того, что модель написала в аргументах. Модель не может
 * попросить чужой личный список, потому что ей нечем его назвать.
 */

/** Сколько строк отдаём максимум. Дальше это уже не ответ, а выгрузка базы. */
const MAX_ROWS = 40;

/**
 * Два инструмента, а не один с полем «что смотреть».
 *
 * У них разные вопросы: у календаря — какой отрезок, у доски — который из двух
 * списков. Слепленные в один инструмент, они дают схему, где половина полей
 * бессмысленна при любом вызове, а `strict` требует все обязательные поля разом.
 *
 * Перечисления — то же, ради чего они у `navigate`: модель, которой позволено
 * написать дату строкой, однажды напишет «следующий вторник», и это придётся
 * разбирать. Здесь выбирать можно только из того, что мы умеем посчитать.
 */
export const CALENDAR_TOOL: Anthropic.Beta.BetaTool = {
  name: 'calendar',
  description:
    'Look at the shared calendar. Use this whenever they ask what is happening, ' +
    'when something is, or whether they are free — never guess at it.',
  input_schema: {
    type: 'object',
    properties: {
      when: {
        type: 'string',
        enum: ['today', 'tomorrow', 'week', 'month'],
        description: 'Which stretch of the calendar to read.'
      }
    },
    required: ['when'],
    additionalProperties: false
  },
  strict: true
};

export const BOARD_TOOL: Anthropic.Beta.BetaTool = {
  name: 'board',
  description:
    'Look at the sticky notes on the todo board. Use this whenever they ask what ' +
    'they have to do, or what is on the board — never guess at it.',
  input_schema: {
    type: 'object',
    properties: {
      which: {
        type: 'string',
        enum: ['shared', 'mine'],
        description:
          'The board everyone shares, or this person’s own private one.'
      }
    },
    required: ['which'],
    additionalProperties: false
  },
  strict: true
};

export const WEATHER_TOOL: Anthropic.Beta.BetaTool = {
  name: 'weather',
  description:
    'Look at the weather over Zurich, where all three of them live. Use this for ' +
    'anything about the sky — how cold it is, whether to take an umbrella, what ' +
    'the weekend looks like.',
  input_schema: {
    type: 'object',
    properties: {
      when: {
        type: 'string',
        enum: ['now', 'week'],
        description: 'This minute, or the seven days ahead.'
      }
    },
    required: ['when'],
    additionalProperties: false
  },
  strict: true
};

/**
 * Поезда — справочная по расписанию (второй заход, декабрь 2026).
 *
 * Первый заход был инструментом без аргументов: ближайшие с HB домой каждому
 * из троих, и модель сама находила строку с именем собеседника. Этого хватало
 * на «когда домой», но не на справочную: «как из Винти в Берн завтра к девяти»,
 * «когда последний», «к Борису». Теперь у инструмента откуда, куда, день, час и
 * режим. Станции — словами, как их сказали: что именно взято, решает
 * `travel/resolve.ts` по тому же правилу «не угадывать», а не модель.
 *
 * День и час — строками фиксированного вида, как у `add_event`: перечисление
 * на все часы суток не составить. Разбор — в коде, мусор отвечает словами.
 */
export const TRAINS_TOOL: Anthropic.Beta.BetaTool = {
  name: 'trains',
  description:
    'The timetable desk: real SBB connections between two Swiss stops — trains, trams, buses. ' +
    'Use this for anything about getting somewhere or getting home, when to leave, or how late ' +
    'the last one runs. Never guess a time.',
  input_schema: {
    type: 'object',
    properties: {
      from: {
        type: 'string',
        description:
          'Where from, as they said it: a stop ("Oerlikon", "Bern"), "home" for their own station, ' +
          'or one of the three by name for that person\'s station. Empty string means Zürich HB.'
      },
      to: {
        type: 'string',
        description: 'Where to, the same way. Empty string means their own home station.'
      },
      mode: {
        type: 'string',
        enum: ['leave', 'arrive', 'last'],
        description:
          '"leave": connections leaving at or after day+time. "arrive": ones that get there by ' +
          'day+time. "last": the last connection of that night (time is ignored).'
      },
      day: {
        type: 'string',
        description: 'The date as exactly YYYY-MM-DD, worked out from the date you were given. Empty string means today.'
      },
      time: {
        type: 'string',
        description: 'Zurich time as exactly HH:MM, 24-hour. Empty string means right now.'
      }
    },
    required: ['from', 'to', 'mode', 'day', 'time'],
    additionalProperties: false
  },
  strict: true
};

/**
 * Поездка на событие календаря: когда выезжать, кто из троих первый, последний
 * домой. Отдельным инструментом, а не тремя вызовами `trains`: гонка — это
 * три маршрута разом, и по одному на ход они съели бы весь `MAX_STEPS`.
 */
export const TRIP_TOOL: Anthropic.Beta.BetaTool = {
  name: 'trip',
  description:
    'For an event in the shared calendar that has a station: when this person has to leave ' +
    'home to make it, who of the three gets there first, and the last connection home after. ' +
    'Use this for "when do I leave for X", "who is first at X", "how do we get to X".',
  input_schema: {
    type: 'object',
    properties: {
      event: {
        type: 'string',
        description:
          'A word or two from the event\'s title as they said it ("кино", "basket"). Empty string ' +
          'means the next upcoming event that has a station.'
      }
    },
    required: ['event'],
    additionalProperties: false
  },
  strict: true
};

export const LOOKUP_TOOLS = [CALENDAR_TOOL, BOARD_TOOL, WEATHER_TOOL, TRAINS_TOOL, TRIP_TOOL];

const LOOKUP_NAMES = new Set(LOOKUP_TOOLS.map((tool) => tool.name));

/** Есть ли у нас исполнитель под это имя. Всё прочее уходит `navigate`. */
export const isLookup = (name: string) => LOOKUP_NAMES.has(name);

/**
 * Время суток в Цюрихе, словами, которые не надо разбирать.
 *
 * Календарь всего сайта живёт в цюрихских сутках — общий факт должен выглядеть
 * одинаково у всех троих, где бы они ни сидели. Мопс обязан считать так же,
 * иначе в половине двенадцатого ночи он будет спорить с сеткой о том, какой
 * сегодня день.
 */
function nowInZurich(): { key: string; line: string } {
  const now = new Date();
  const key = dayKey(now);
  const stamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: ZONE,
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(now);
  return { key, line: `Right now it is ${key} ${stamp} in Zurich (${ZONE}).` };
}

/**
 * `2026-09-19 19:00-20:30 — зал · added by Trqwaa` — одна строка на событие.
 *
 * Имя подписано словами, а не скобками. Со скобками модель читала их как «чьё
 * это»: событие, которое завёл Trqwaa, в ответе становилось «борис в зале» —
 * имя из скобок она принимала за участника и подставляла не то. Кто завёл — это
 * всё, что мы знаем; так и написано.
 */
function eventLine(
  span: string,
  event: Awaited<ReturnType<typeof rangeEvents>>[string][number],
  station: string | null
) {
  const by = `added by ${event.author}`;
  // Станция — чтобы мопс знал, что про это событие можно спросить `trip`.
  const stop = station ? ` · station ${station}` : '';
  if (event.allDay) return `${span} all day — ${event.title}${stop} · ${by}`;

  const clock = (at: Date) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(at);

  const hours = event.endsAt
    ? `${clock(event.startsAt)}-${clock(event.endsAt)}`
    : clock(event.startsAt);
  const where = event.location ? ` · at ${event.location}` : '';
  return `${span} ${hours} — ${event.title}${where}${stop} · ${by}`;
}

async function readCalendar(when: string): Promise<string> {
  const { key, line } = nowInZurich();

  const days =
    when === 'today'
      ? [key]
      : when === 'tomorrow'
        ? [shiftDay(key, 1)]
        : visibleDays(when === 'week' ? 'week' : 'month', key);

  const byDay = await rangeEvents(days);

  // Одна строка на событие, а не на день.
  //
  // `rangeEvents` раскладывает многодневное событие в каждый его день — сетке
  // так и надо, иначе поездка видна только в день отъезда. В пересказе это
  // читается как несколько разных событий: мопс увидел один день рождения в
  // двух клетках и спросил, зачем отмечать дважды. Здесь дни схлопываются
  // обратно в отрезок, и событие называется ровно один раз.
  const seen = new Map<string, { first: string; last: string; event: (typeof byDay)[string][number] }>();
  for (const day of days) {
    for (const event of byDay[day] ?? []) {
      const known = seen.get(event.id);
      if (known) known.last = day;
      else seen.set(event.id, { first: day, last: day, event });
    }
  }

  const extras = await eventExtras([...seen.keys()]);
  const rows = [...seen.values()].map(({ first, last, event }) =>
    eventLine(first === last ? first : `${first}…${last}`, event, extras[event.id]?.station?.name ?? null)
  );

  const range = days.length === 1 ? days[0] : `${days[0]} … ${days[days.length - 1]}`;
  const head = `${line}\nSHARED CALENDAR, ${range}:`;

  // Пусто — это ответ, и ответ важный. Без такой строки модель видит хвост
  // промпта без данных и дописывает правдоподобное: в прошлый раз ровно так
  // появлялись встречи, которых никто не заводил.
  if (rows.length === 0) return `${head}\nnothing at all in this range.`;

  const shown = rows.slice(0, MAX_ROWS);
  const rest = rows.length - shown.length;
  return `${head}\n${shown.join('\n')}${rest > 0 ? `\n(+${rest} more, not shown)` : ''}`;
}

async function readBoard(which: string, userId: string): Promise<string> {
  const shared = which !== 'mine';
  const notes = await boardNotes(userId, shared);
  const head = `${shared ? 'SHARED' : 'THEIR OWN PRIVATE'} BOARD:`;

  if (notes.length === 0) return `${head}\nnothing pinned to it.`;

  const shown = notes.slice(0, MAX_ROWS);
  const rest = notes.length - shown.length;
  const rows = shown.map(
    (note) => `- ${note.title}${note.done ? ' [done]' : ''} · added by ${note.author}`
  );
  return `${head}\n${rows.join('\n')}${rest > 0 ? `\n(+${rest} more, not shown)` : ''}`;
}

async function readWeather(when: string): Promise<string> {
  const weather = await getWeather();
  // `getWeather` уже проглатывает свои ошибки и отдаёт null — значит провайдер
  // не ответил. Для мопса это не то же самое, что «ясно»: он должен сказать,
  // что не видит, а не придумать погоду.
  if (!weather) return 'the weather provider did not answer — say you cannot see it.';

  const deg = (n: number) => `${Math.round(n)}°`;
  // The same words the panel uses: a low and a high, and four moments of the
  // day. "10°…21°" left the dog to guess which end was the morning, the same
  // way it left the people reading the tile.
  const describe = (day: (typeof weather.days)[number]) => {
    const parts = (['night', 'morning', 'day', 'evening'] as const)
      .flatMap((name) => {
        const part = day.parts[name];
        return part ? [`${name === 'day' ? 'afternoon' : name} ${deg(part.temp)} ${part.condition}`] : [];
      })
      .join(', ');
    const wet =
      day.precip >= 0.1
        ? `rain or snow ${Math.round(day.rain)}%, ${day.precip} mm`
        : `rain or snow ${Math.round(day.rain)}%`;
    const wind = day.wind !== null ? `, wind up to ${Math.round(day.wind)} km/h` : '';
    return `low ${deg(day.min)}, high ${deg(day.max)}, ${day.condition}; ${parts}; ${wet}${wind}`;
  };

  const today = weather.days[0];
  const now =
    `WEATHER IN ZURICH right now: ${deg(weather.temp)}, feels like ${deg(weather.feels)}, ` +
    `${weather.condition}${weather.isDay ? '' : ', at night'}. ` +
    (today
      ? `Today: ${describe(today)}.`
      : `Today low ${deg(weather.min)}, high ${deg(weather.max)}, chance of rain or snow ${Math.round(weather.rain)}%.`);

  if (when !== 'week') return now;
  if (weather.days.length <= 1) return `${now}\nNo forecast beyond today came back.`;

  const rows = weather.days.slice(1).map((day) => `${day.date}: ${describe(day)}`);
  return `${now}\nTHE WEEK AHEAD:\n${rows.join('\n')}`;
}

const clockOf = (at: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(at)
  );

/** `S9 18:04 from platform 3 → 18:41, direct, 37 min` — одна поездка строкой. */
function journeyLine(j: Journey): string {
  const lines = j.legs.map((leg) => leg.line).join(' + ') || '?';
  const late = j.delay > 0 ? ` (+${j.delay} min late)` : '';
  const where = j.platform ? ` from platform ${j.platform}` : '';
  const changes = j.transfers > 0 ? `${j.transfers} change(s)` : 'direct';
  return `${lines} ${clockOf(j.departs)}${late}${where} → arrives ${clockOf(j.arrives)}, ${changes}, ${j.minutes} min`;
}

/** Что сказать модели про станцию, которую взять не вышло. */
function unresolved(side: string, said: string, r: Exclude<Resolved, { kind: 'ok' }>): string {
  if (r.kind === 'noHome') return `${r.who} has not set a home station on the site, so "${side}" cannot be worked out — say so; it is set on the trains page.`;
  if (r.kind === 'many')
    return `"${said}" (${side}) matches several stops: ${r.options.map((o) => o.name).join('; ')}. Ask which one they mean — do not pick.`;
  return `SBB knows no stop called "${said}" (${side}). Say so and ask them to name it differently.`;
}

async function people(userId: string): Promise<{ asker: Member; members: Member[] }> {
  const members = await everyone();
  const asker = members.find((m) => m.id === userId) ?? { id: userId, name: 'them', station: null };
  return { asker, members };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

async function readTrains(
  args: { from?: string; to?: string; mode?: string; day?: string; time?: string },
  userId: string
): Promise<string> {
  const { line, key } = nowInZurich();
  const { asker, members } = await people(userId);
  const said = { from: args.from ?? '', to: args.to ?? '' };

  const [from, to] = await Promise.all([
    resolvePlace(said.from, asker, members, 'hb'),
    resolvePlace(said.to, asker, members, 'home')
  ]);
  if (from.kind !== 'ok') return `${line}\n${unresolved('from', said.from, from)}`;
  if (to.kind !== 'ok') return `${line}\n${unresolved('to', said.to, to)}`;
  if (from.station.id === to.station.id) return `${line}\nFrom and to are the same stop (${from.station.name}) — nothing to ride.`;

  const day = args.day && DAY.test(args.day) ? args.day : '';
  const time = args.time && CLOCK.test(args.time) ? args.time : '';
  if ((args.day && !day) || (args.time && !time)) {
    return `${line}\nThe day must be YYYY-MM-DD and the time HH:MM — ask them again rather than guess.`;
  }

  const head =
    `${line}\nFROM ${from.station.name} (for ${from.how}) TO ${to.station.name} (for ${to.how}). ` +
    'Name both stops in your answer.';

  if (args.mode === 'last') {
    const night = day || serviceNight();
    const last = await lastTrain(from.station.id, to.station.id, night);
    if (!last) return `${head}\nSBB found no last connection for the night of ${night}. Say so.`;
    const gone = last.journey.departs + last.journey.delay * 60_000 < Date.now();
    return (
      `${head}\nLAST CONNECTION on the night of ${night}: ${journeyLine(last.journey)}` +
      (last.allNight ? '\nNight lines run until the morning that night, so this is the last before the first morning trains.' : '') +
      (gone ? '\nIt has already left.' : '')
    );
  }

  const arriving = args.mode === 'arrive';
  const when = day || time ? zurichAt(day || key, time || nowClock()) : null;
  if (arriving && !when) return `${head}\n"arrive" needs a time to arrive by — ask them for it.`;

  const list = await journeys({ from: from.station.id, to: to.station.id, when, arriving });
  const now = Date.now();
  // Только то, что ещё не ушло: кеш живёт минуту, и за минуту поезд уезжает.
  const shown = (arriving ? list.filter((j) => when && j.arrives <= when.getTime()).slice(-4) : list)
    .filter((j) => j.departs + j.delay * 60_000 > now)
    .slice(0, 4);
  if (shown.length === 0) return `${head}\nNo connections found for that time. Say so.`;

  const what = arriving
    ? `CONNECTIONS ARRIVING BY ${clockOf(when!.getTime())} on ${dayKey(when!)} (the last one listed leaves latest and still makes it):`
    : `CONNECTIONS LEAVING${when ? ` FROM ${clockOf(when.getTime())} on ${dayKey(when)}` : ' NOW'}:`;
  return `${head}\n${what}\n${shown.map((j) => `- ${journeyLine(j)}`).join('\n')}`;
}

/** «ЧЧ:ММ» сейчас по Цюриху. */
function nowClock(): string {
  return clockOf(Date.now());
}

async function readTrip(args: { event?: string }, userId: string): Promise<string> {
  const { line } = nowInZurich();
  const found = await upcomingTrips(args.event ?? '');
  if (found.length === 0) {
    return (
      `${line}\nNo upcoming event${args.event ? ` matching "${args.event}"` : ''} in the next two weeks has a ` +
      'station set. A station is picked in the calendar, under "more" when editing the event. Say so — do not guess one.'
    );
  }

  const event = found[0];
  const station = event.station!;
  const { asker, members } = await people(userId);
  const runners = await race(members, station, event.startsAt);
  const started = event.startsAt.getTime() <= Date.now();

  const head =
    `${line}\nEVENT: ${event.title}, ${dayKey(event.startsAt)} ${clockOf(event.startsAt.getTime())}` +
    `${event.location ? `, at ${event.location}` : ''}, station ${station.name}.` +
    (found.length > 1 ? ` (Other matching events: ${found.slice(1, 4).map((e) => `${e.title} ${dayKey(e.startsAt)}`).join('; ')}.)` : '');

  const row = (r: (typeof runners)[number]) => {
    const who = r.id === userId ? `${r.name} (the one asking)` : r.name;
    if (r.state === 'there') return `${who}: lives at that station, already there.`;
    if (r.state === 'noStation') return `${who}: has no home station set — cannot say.`;
    if (r.state === 'failed') return `${who}: SBB did not answer.`;
    if (r.state === 'none' || !r.journey) return `${who}: SBB found nothing that makes it.`;
    return `${who}: from ${r.station?.name} — ${journeyLine(r.journey)}`;
  };

  const mine = runners.find((r) => r.id === userId);
  const lines = [
    head,
    started
      ? 'It has already started, so these are the connections if they leave right now.'
      : 'Each line is the LATEST connection that still arrives by the start — leaving later means being late.',
    `THIS PERSON: ${mine ? row(mine) : 'unknown'}`,
    'WHO GETS THERE FIRST (in order of arrival):',
    ...runners.map((r, i) => `${i + 1}. ${row(r)}`)
  ];

  if (asker.station && asker.station.id !== station.id) {
    const end = event.endsAt ?? event.startsAt;
    const night = serviceNight(end);
    const last = await lastTrain(station.id, asker.station.id, night).catch(() => null);
    lines.push(
      last
        ? `LAST WAY HOME for this person that night: ${journeyLine(last.journey)}${last.allNight ? ' (night lines run until morning)' : ''}`
        : 'LAST WAY HOME: SBB did not find one.'
    );
  }
  return lines.join('\n');
}

/**
 * Выполнить вызов и вернуть то, что уедет обратно модели.
 *
 * Ошибку не роняем наружу: упавший запрос к базе здесь — это мопс, который не
 * смог посмотреть, а не сломанный сайт. Он получает строку, которую может
 * произнести, и разговор продолжается. Но в лог она попадает: молчаливое
 * вырождение в «ничего не нашёл» неотличимо снаружи от пустого календаря.
 */
export async function runLookup(
  name: string,
  input: unknown,
  userId: string
): Promise<string> {
  const args = (input ?? {}) as {
    when?: string;
    which?: string;
    from?: string;
    to?: string;
    mode?: string;
    day?: string;
    time?: string;
    event?: string;
  };
  try {
    if (name === 'calendar') return await readCalendar(args.when ?? 'week');
    if (name === 'weather') return await readWeather(args.when ?? 'now');
    if (name === 'trains') return await readTrains(args, userId);
    if (name === 'trip') return await readTrip(args, userId);
    return await readBoard(args.which ?? 'shared', userId);
  } catch (error) {
    console.warn(`[podshar] инструмент ${name} не отработал:`, error);
    return 'could not read it this time — say so, do not make something up.';
  }
}
