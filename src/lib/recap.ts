import 'server-only';

import { getTranslations } from 'next-intl/server';

import type { Locale } from '@/i18n/routing';
import { zurichMidnight } from './calendar/events';
import { ZONE } from './calendar/scales';
import { localName, namesFor } from './cinema/views';
import { prisma } from './db';
import { RECAP_YEAR } from './festive';
import { countsVolume, exerciseName, kindOf } from './gym/exercises';
import { PATCHES } from './patches';
import type { RecapCell, RecapPayload, RecapPerson, RecapSlide } from './recap-types';

/**
 * «Итоги года» — подшар за год слайдами, как Spotify Wrapped.
 *
 * Всё считается из того, что и так лежит в базе и в списке патчей, одним
 * заходом по нажатию (`/api/recap`). Ничего не хранится и никакой миграции.
 * Слайд без данных не показывается: пустое «0 матчей» — не итог.
 *
 * Люди — из базы, сколько бы их ни было: на сайте уже не трое. Матерится
 * только мопс (`pug`), остальной текст говорит ровным голосом.
 */

/** Re 460 весит 84 тонны — им меряется железо, поднятое в зале. */
const LOCOMOTIVE_TONS = 84;
/** С какого числа матчей винрейт что-то значит. */
const FAIR_MATCHES = 30;

/**
 * Что построили и когда — руками: патч отвечает «что изменилось», а не «какой
 * раздел родился», и вытащить это из текста нечем. Даты — из `lib/patches.ts`.
 */
const BUILT: [string, string][] = [
  ['pug', '2026-09-05'],
  ['weather', '2026-09-12'],
  ['calendar', '2026-09-15'],
  ['todos', '2026-09-16'],
  ['games', '2026-09-24'],
  ['trains', '2026-09-27'],
  ['pult', '2026-10-19'],
  ['news', '2026-10-20'],
  ['domain', '2026-10-26'],
  ['gym', '2026-10-31'],
  ['bot', '2026-12-29'],
  ['cinema', '2026-12-29']
];

type Member = RecapPerson & { id: string; handle: string };

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const top = <T,>(list: T[], score: (item: T) => number): T | undefined => (list.length ? list.reduce((a, b) => (score(b) > score(a) ? b : a)) : undefined);

export async function buildRecap(locale: Locale, userId: string): Promise<RecapPayload> {
  const from = zurichMidnight(`${RECAP_YEAR}-01-01`);
  const to = zurichMidnight(`${RECAP_YEAR + 1}-01-01`);
  const year = { gte: from, lt: to };

  const [t, titlesLocale, members, workouts, lifted, heaviest, played, marathon, marks, love, events, notes, routes, sleep, food] = await Promise.all([
    getTranslations({ locale, namespace: 'recap' }),
    namesFor(userId, locale),
    prisma.user.findMany({ select: { id: true, handle: true, displayName: true, avatarPreset: true }, orderBy: { createdAt: 'asc' } }),
    prisma.gymSession.groupBy({ by: ['userId'], where: { scheduledFor: year, completedAt: { not: null } }, _count: { _all: true } }),
    // Тоннаж по упражнениям: у гравитрона вес — помощь, а не нагрузка, и его отсеивает `countsVolume`.
    prisma.$queryRaw<{ userId: string; exercise: string; sets: number; kg: number }[]>`
      SELECT g."userId", s."exercise", count(*)::int AS sets, coalesce(sum(s."weight" * s."reps"), 0)::float8 AS kg
      FROM gym_sets s JOIN gym_sessions g ON g."id" = s."sessionId"
      WHERE s."done" AND NOT s."warmup" AND g."completedAt" IS NOT NULL AND g."scheduledFor" >= ${from} AND g."scheduledFor" < ${to}
      GROUP BY 1, 2`,
    prisma.gymSet.findMany({
      where: { done: true, warmup: false, weight: { gt: 0 }, reps: { gt: 0 }, session: { scheduledFor: year, completedAt: { not: null } } },
      orderBy: [{ weight: 'desc' }, { reps: 'desc' }],
      take: 40,
      select: { exercise: true, weight: true, reps: true, session: { select: { userId: true } } }
    }),
    prisma.$queryRaw<{ userId: string; game: string; n: number; wins: number; decided: number; seconds: number }[]>`
      SELECT a."userId", m."game"::text AS game, count(*)::int AS n,
        count(*) FILTER (WHERE m."result" = 'WIN')::int AS wins,
        count(*) FILTER (WHERE m."result" IN ('WIN', 'LOSS'))::int AS decided,
        coalesce(sum(m."durationSec"), 0)::float8 AS seconds
      FROM match_records m JOIN game_accounts a ON a."id" = m."accountId"
      WHERE m."playedAt" >= ${from} AND m."playedAt" < ${to}
      GROUP BY 1, 2`,
    // Рекорд за день — по цюрихским суткам: в базе время в UTC без пояса.
    prisma.$queryRaw<{ userId: string; day: string; n: number }[]>`
      SELECT a."userId", to_char((m."playedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${ZONE}, 'YYYY-MM-DD') AS day, count(*)::int AS n
      FROM match_records m JOIN game_accounts a ON a."id" = m."accountId"
      WHERE m."playedAt" >= ${from} AND m."playedAt" < ${to}
      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 1`,
    // Оценки — все, а не за год: их привезли импортом, и даты у них старые.
    prisma.cinemaMark.groupBy({ by: ['userId'], where: { rating: { not: null } }, _count: { _all: true }, _avg: { rating: true } }),
    prisma.cinemaMark.groupBy({
      by: ['titleId'],
      where: { rating: { not: null } },
      _count: { _all: true },
      _min: { rating: true },
      _max: { rating: true },
      having: { userId: { _count: { gte: 2 } } }
    }),
    prisma.calendarEvent.groupBy({ by: ['createdById'], where: { createdAt: year }, _count: { _all: true } }),
    prisma.todoItem.groupBy({ by: ['createdById'], where: { createdAt: year, shared: true }, _count: { _all: true } }),
    prisma.savedRoute.count({ where: { createdAt: year } }),
    prisma.sleepEntry.count({ where: { night: { startsWith: String(RECAP_YEAR) } } }),
    prisma.foodEntry.count({ where: { eatenOn: { startsWith: String(RECAP_YEAR) } } })
  ]);

  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const tenth = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dayName = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const dayShort = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
  const and = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
  const noon = (key: string) => new Date(`${key}T12:00:00Z`);
  // Месяцы — строчными, как везде на сайте.
  const dayOf = (key: string) => dayName.format(noon(key)).toLocaleLowerCase(locale);
  const tonsText = (kg: number) => (kg >= 100_000 ? whole : tenth).format(kg / 1000);

  const people: Member[] = members.map((m) => ({ id: m.id, handle: m.handle.toLowerCase(), name: m.displayName.split(' ')[0], avatarPreset: m.avatarPreset }));
  const byId = new Map(people.map((p) => [p.id, p]));
  const nameOf = (id: string) => byId.get(id)?.name ?? '?';
  const face = ({ name, avatarPreset }: Member): RecapPerson => ({ name, avatarPreset });

  // ---- Сводка по людям --------------------------------------------------------
  const patches = PATCHES.filter((p) => p.date.startsWith(String(RECAP_YEAR)));
  const wrote = (m: Member) => patches.filter((p) => [m.handle, m.name.toLowerCase()].includes(p.author.toLowerCase())).length;
  const stats = people.map((m) => {
    const lifts = lifted.filter((row) => row.userId === m.id);
    const games = played.filter((row) => row.userId === m.id);
    const mark = marks.find((row) => row.userId === m.id);
    const decided = sum(games.map((g) => g.decided));
    return {
      m,
      patches: wrote(m),
      workouts: workouts.find((row) => row.userId === m.id)?._count._all ?? 0,
      sets: sum(lifts.map((row) => row.sets)),
      kg: sum(lifts.filter((row) => countsVolume(kindOf(row.exercise))).map((row) => row.kg)),
      matches: sum(games.map((g) => g.n)),
      dota: sum(games.filter((g) => g.game === 'DOTA2').map((g) => g.n)),
      rate: decided > 0 ? Math.round((100 * sum(games.map((g) => g.wins))) / decided) : null,
      ratings: mark?._count._all ?? 0,
      avg: mark?._avg.rating ?? null,
      events: events.find((row) => row.createdById === m.id)?._count._all ?? 0,
      notes: notes.find((row) => row.createdById === m.id)?._count._all ?? 0
    };
  });
  type Stat = (typeof stats)[number];

  const slides: RecapSlide[] = [];
  // Тире не начинает строку: пробел перед ним — неразрывный.
  const glue = (text: string) => text.replaceAll(' — ', '\u00a0— ');
  const add = (slide: RecapSlide) => {
    slides.push({ ...slide, lines: slide.lines?.map(glue), pug: slide.pug && glue(slide.pug) });
  };

  // ---- Обложка ----------------------------------------------------------------
  const first = patches.at(-1)?.date ?? `${RECAP_YEAR}-09-02`;
  const age = Math.round((noon(`${RECAP_YEAR}-12-31`).getTime() - noon(first).getTime()) / 86_400_000) + 1;
  add({ id: 'cover', tone: 'velvet', label: t('cover.label'), title: t('cover.title', { year: String(RECAP_YEAR) }), lines: [t('cover.line', { days: age })], stage: true });

  // ---- Обновы -----------------------------------------------------------------
  const months = [...new Set(patches.map((p) => p.date.slice(0, 7)))].sort().map((key) => ({ key, n: patches.filter((p) => p.date.startsWith(key)).length }));
  const most = Math.max(1, ...months.map((x) => x.n));
  const days = [...new Set(patches.map((p) => p.date))].map((key) => ({ key, n: patches.filter((p) => p.date === key).length }));
  const wild = top(days, (d) => d.n);
  add({
    id: 'patches',
    tone: 'night',
    label: t('patches.label'),
    big: { value: patches.length, text: whole.format(patches.length) },
    title: t('patches.title', { n: patches.length }),
    bars: months.map((x) => ({ label: monthName.format(noon(`${x.key}-15`)).toLocaleLowerCase(locale), text: whole.format(x.n), share: x.n / most })),
    lines: wild ? [t('patches.wild', { date: dayOf(wild.key), n: wild.n })] : [],
    pug: t('pug.patches')
  });

  // ---- Что построили и кто ----------------------------------------------------
  add({
    id: 'built',
    tone: 'sky',
    label: t('built.label'),
    title: t('built.title'),
    steps: BUILT.map(([key, date]) => ({ when: dayShort.format(noon(date)), what: t(`built.${key}`) }))
  });
  const makers = stats.filter((s) => s.patches > 0).sort((a, b) => b.patches - a.patches);
  const testers = stats.filter((s) => s.patches === 0);
  if (makers.length > 0) {
    add({
      id: 'makers',
      tone: 'wine',
      label: t('makers.label'),
      title: t('makers.title'),
      bars: makers.map((s) => ({ label: s.m.name, person: face(s.m), text: t('count.patches', { n: s.patches }), share: s.patches / makers[0].patches })),
      lines: testers.length ? [t('makers.rest', { names: and.format(testers.map((s) => s.m.name)) })] : []
    });
  }

  // ---- Зал --------------------------------------------------------------------
  const kg = sum(stats.map((s) => s.kg));
  if (kg >= 1000) {
    const lifters = stats.filter((s) => s.kg > 0).sort((a, b) => b.kg - a.kg);
    const engines = Math.round(kg / 1000 / LOCOMOTIVE_TONS);
    const record = heaviest.find((set) => kindOf(set.exercise) === 'weight');
    add({
      id: 'gym',
      tone: 'fir',
      label: t('gym.label'),
      big: { value: Math.round(kg / 1000), text: whole.format(kg / 1000) },
      title: t('gym.title', { n: Math.round(kg / 1000) }),
      lines: [
        ...(engines >= 1 ? [t('gym.engines', { n: engines })] : []),
        `${t('count.workouts', { n: sum(stats.map((s) => s.workouts)) })}, ${t('count.sets', { n: sum(stats.map((s) => s.sets)) })}`,
        ...(record
          ? [t('gym.record', { exercise: exerciseName(record.exercise, locale), weight: tidy(record.weight ?? 0, locale), reps: record.reps ?? 0, name: nameOf(record.session.userId) })]
          : [])
      ],
      bars: lifters.length > 1 ? lifters.map((s) => ({ label: s.m.name, person: face(s.m), text: t('gym.tons', { n: tonsText(s.kg) }), share: s.kg / lifters[0].kg })) : undefined,
      pug: t('pug.gym')
    });
  }

  // ---- Игры -------------------------------------------------------------------
  const matches = sum(stats.map((s) => s.matches));
  if (matches > 0) {
    const players = stats.filter((s) => s.matches > 0).sort((a, b) => b.matches - a.matches);
    const hours = Math.round(sum(played.map((row) => row.seconds)) / 3600);
    const dota = sum(stats.map((s) => s.dota));
    const best = marathon[0];
    add({
      id: 'games',
      tone: 'night',
      label: t('games.label'),
      big: { value: matches, text: whole.format(matches) },
      title: t('games.title', { n: matches }),
      bars: players.map((s) => ({
        label: s.m.name,
        person: face(s.m),
        text: s.rate === null ? t('count.matches', { n: s.matches }) : `${t('count.matches', { n: s.matches })} · ${t('games.rate', { rate: s.rate })}`,
        share: s.matches / players[0].matches
      })),
      lines: [
        ...(hours >= 24 ? [t('games.hours', { h: hours, d: Math.round(hours / 24) })] : []),
        ...(dota > 0 && dota < matches ? [t('games.split', { brawl: whole.format(matches - dota), dota: whole.format(dota) })] : []),
        ...(best && best.n >= 10 ? [t('games.marathon', { name: nameOf(best.userId), n: best.n, date: dayOf(best.day) })] : [])
      ],
      pug: t('pug.games')
    });
  }

  // ---- Кино -------------------------------------------------------------------
  const critics = stats.filter((s) => s.ratings > 0 && s.avg !== null).sort((a, b) => b.ratings - a.ratings);
  const ratings = sum(critics.map((s) => s.ratings));
  if (ratings > 0) {
    const kind = top(critics, (s) => s.avg ?? 0);
    const strict = top(critics, (s) => -(s.avg ?? 0));
    const tens = love.filter((row) => row._min.rating === 10 && row._count._all >= Math.min(3, critics.length)).slice(0, 3);
    const row = top(love, (r) => (r._max.rating ?? 0) - (r._min.rating ?? 0));
    const fightId = row && (row._max.rating ?? 0) - (row._min.rating ?? 0) >= 4 ? row.titleId : null;
    const [named, sides] = await Promise.all([
      prisma.cinemaTitle.findMany({ where: { id: { in: [...tens.map((r) => r.titleId), ...(fightId ? [fightId] : [])] } }, select: { id: true, title: true, names: true } }),
      fightId ? prisma.cinemaMark.findMany({ where: { titleId: fightId, rating: { not: null } }, orderBy: { rating: 'desc' }, select: { userId: true, rating: true } }) : []
    ]);
    const titleOf = (id: string) => {
      const film = named.find((r) => r.id === id);
      return film ? localName(film, titlesLocale) : '';
    };
    const [high, low] = [sides[0], sides.at(-1)];
    add({
      id: 'cinema',
      tone: 'velvet',
      label: t('cinema.label'),
      big: { value: ratings, text: whole.format(ratings) },
      title: t('cinema.title', { n: ratings }),
      // Полоска — средняя из десяти: та же цифра, что подписана справа.
      bars: [...critics]
        .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0))
        .map((s) => ({ label: s.m.name, person: face(s.m), text: t('cinema.avg', { avg: tenth.format(s.avg ?? 0) }), share: (s.avg ?? 0) / 10 })),
      lines: [
        ...(kind && strict && kind !== strict ? [t('cinema.poles', { kind: kind.m.name, strict: strict.m.name })] : []),
        ...(tens.length ? [t('cinema.love', { titles: and.format(tens.map((r) => titleOf(r.titleId))) })] : []),
        ...(fightId && high && low
          ? [t('cinema.fight', { title: titleOf(fightId), a: nameOf(high.userId), high: tidy(high.rating ?? 0, locale), b: nameOf(low.userId), low: tidy(low.rating ?? 0, locale) })]
          : [])
      ],
      pug: t('pug.cinema')
    });
  }

  // ---- Быт --------------------------------------------------------------------
  const cell = (key: string, n: number): RecapCell[] => (n > 0 ? [{ value: whole.format(n), label: t(`cells.${key}`, { n }) }] : []);
  const small = [
    ...cell('events', sum(events.map((r) => r._count._all))),
    ...cell('notes', sum(notes.map((r) => r._count._all))),
    ...cell('routes', routes),
    ...cell('nights', sleep),
    ...cell('meals', food)
  ];
  if (small.length > 1) add({ id: 'small', tone: 'sky', label: t('small.label'), title: t('small.title'), cells: small });

  // ---- Лично ты ---------------------------------------------------------------
  const me = stats.find((s) => s.m.id === userId);
  if (me) {
    const mine = [
      ...cell('patches', me.patches),
      ...cell('workouts', me.workouts),
      ...(me.kg >= 1000 ? [{ value: tonsText(me.kg), label: t('cells.tons', { n: Math.round(me.kg / 1000) }) }] : []),
      ...cell('matches', me.matches),
      ...(me.rate !== null && me.matches >= FAIR_MATCHES ? [{ value: `${me.rate}%`, label: t('cells.rate') }] : []),
      ...cell('ratings', me.ratings),
      ...cell('events', me.events),
      ...cell('notes', me.notes)
    ];
    add({ id: 'you', tone: 'dusk', label: t('you.label'), title: t('you.title', { name: me.m.name }), cells: mine, lines: mine.length ? [] : [t('you.quiet')] });
  }

  // ---- Титулы -----------------------------------------------------------------
  /**
   * Каждому — один: по списку сверху вниз титул берёт первый в нём, у кого
   * титула ещё нет. Поэтому никто не остаётся без награды и никто не забирает
   * две, а кому не досталось ничего — тень.
   */
  const ladder: { key: string; score: (s: Stat) => number; why: (s: Stat) => string }[] = [
    { key: 'hauler', score: (s) => (s.kg >= 5000 ? s.kg : 0), why: (s) => t('titles.haulerWhy', { n: tonsText(s.kg) }) },
    { key: 'builder', score: (s) => s.patches, why: (s) => t('count.patches', { n: s.patches }) },
    { key: 'critic', score: (s) => (s.ratings >= 20 ? 11 - (s.avg ?? 11) : 0), why: (s) => t('titles.criticWhy', { avg: tenth.format(s.avg ?? 0) }) },
    { key: 'dota', score: (s) => s.dota, why: (s) => t('titles.dotaWhy', { n: s.dota }) },
    { key: 'gamer', score: (s) => s.matches, why: (s) => t('count.matches', { n: s.matches }) },
    { key: 'fan', score: (s) => s.ratings, why: (s) => t('count.ratings', { n: s.ratings }) },
    { key: 'planner', score: (s) => s.events, why: (s) => t('titles.plannerWhy', { n: s.events }) }
  ];
  const won = new Map<string, { title: string; why: string }>();
  for (const step of ladder) {
    const winner = top(stats.filter((s) => !won.has(s.m.id) && step.score(s) > 0), step.score);
    // Титул — у лучшего из всех, а не у лучшего из оставшихся: «второй по доте» — не награда.
    if (winner && step.score(winner) >= 0.6 * Math.max(...stats.map(step.score))) won.set(winner.m.id, { title: t(`titles.${step.key}`), why: step.why(winner) });
  }
  add({
    id: 'titles',
    tone: 'wine',
    label: t('titles.label'),
    title: t('titles.title'),
    awards: stats.map((s) => ({ person: face(s.m), ...(won.get(s.m.id) ?? { title: t('titles.lurker'), why: t('titles.lurkerWhy') }) })),
    pug: t('pug.titles')
  });

  add({ id: 'end', tone: 'sky', label: t('end.label'), title: t('end.title', { name: me?.m.name ?? '' }), lines: [t('end.line', { next: String(RECAP_YEAR + 1) })], stage: true });

  const words = ['dialog', 'close', 'next', 'prev', 'pause', 'play', 'again', 'done', 'hint'] as const;
  return {
    slides,
    words: Object.fromEntries(words.map((key) => [key, t(`words.${key}`, { year: String(RECAP_YEAR) })])) as RecapPayload['words']
  };
}

/** Вес и оценка: 82,5 — с запятой, 80 — без лишнего нуля. */
const tidy = (value: number, locale: Locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
