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
 * «Итоги года» — что было создано на Подшаре за год, карточками, как Spotify
 * Wrapped. На карточке одна мысль и одно крупное число, последняя — сводка.
 *
 * Считается из списка патчей и из того, что и так лежит в базе, одним заходом
 * по нажатию (`/api/recap`). Ничего не хранится, миграций нет. Нет данных —
 * нет карточки.
 *
 * Из базы — только то, что все и так видят на сайте: железо, матчи, оценки
 * кино. Сюда нельзя вес, сон и еду, переписку с мопсом и молчаливые баллы
 * ленты (`cinema_marks.reaction`).
 *
 * Матерится только мопс (`pug`), остальной текст говорит ровным голосом.
 */

/** Первый коммит: с него сайту и день рождения. */
const BORN = '2026-09-01';
/** Коммитов в `main` вместе с этой обновой, `git rev-list --count HEAD`. На Vercel история обрезана — там не посчитать. */
const COMMITS = 214;
/** Re 460 весит 84 тонны — им меряется железо, поднятое в зале. */
const LOCOMOTIVE_TONS = 84;

/**
 * Что построили и когда — руками: патч отвечает «что изменилось», а не «какой
 * раздел родился», и вытащить это из текста нечем. Даты — из `lib/patches.ts`.
 */
const BUILT: [key: string, date: string][] = [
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

/**
 * Самые большие выпуски — сколько строк кода прибавилось с прошлого:
 * `git diff --numstat`, только .ts, .tsx, .css и схема базы. Кино — по своим
 * файлам: его делали две недели вперемешку с ботом.
 */
const BIGGEST: [key: string, version: string, lines: number][] = [
  ['gym', '1.50', 16120],
  ['cinema', '1.80', 9783],
  ['games', '1.0.0', 3041],
  ['coach', '1.52', 2529]
];

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const top = <T,>(list: T[], score: (item: T) => number): T | undefined => (list.length ? list.reduce((a, b) => (score(b) > score(a) ? b : a)) : undefined);

export async function buildRecap(locale: Locale, userId: string): Promise<RecapPayload> {
  const from = zurichMidnight(`${RECAP_YEAR}-01-01`);
  const to = zurichMidnight(`${RECAP_YEAR + 1}-01-01`);
  const year = { gte: from, lt: to };

  const [t, titlesLocale, members, lifted, heaviest, played, marathon, marks, love] = await Promise.all([
    getTranslations({ locale, namespace: 'recap' }),
    namesFor(userId, locale),
    prisma.user.findMany({ select: { id: true, handle: true, displayName: true, avatarPreset: true }, orderBy: { createdAt: 'asc' } }),
    // Тоннаж по упражнениям: у гравитрона вес — помощь, а не нагрузка, и его отсеивает `countsVolume`.
    prisma.$queryRaw<{ userId: string; exercise: string; kg: number }[]>`
      SELECT g."userId", s."exercise", coalesce(sum(s."weight" * s."reps"), 0)::float8 AS kg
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
    })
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

  const nameOf = (id: string) => members.find((m) => m.id === id)?.displayName ?? '?';

  // ---- Кто что сделал ---------------------------------------------------------
  const patches = PATCHES.filter((p) => p.date.startsWith(String(RECAP_YEAR)));
  // Автор — как в списке патчей (`getMemberNames`): по хендлу или нику, ник из базы.
  const wrote = (m: (typeof members)[number]) =>
    patches.filter((p) => [m.handle.toLowerCase(), m.displayName.toLowerCase()].includes(p.author.toLowerCase())).length;
  const stats = members.map((m) => {
    const games = played.filter((row) => row.userId === m.id);
    const mark = marks.find((row) => row.userId === m.id);
    const decided = sum(games.map((g) => g.decided));
    return {
      id: m.id,
      person: { name: m.displayName, avatarPreset: m.avatarPreset } satisfies RecapPerson,
      patches: wrote(m),
      kg: sum(lifted.filter((row) => row.userId === m.id && countsVolume(kindOf(row.exercise))).map((row) => row.kg)),
      matches: sum(games.map((g) => g.n)),
      dota: sum(games.filter((g) => g.game === 'DOTA2').map((g) => g.n)),
      rate: decided > 0 ? Math.round((100 * sum(games.map((g) => g.wins))) / decided) : null,
      ratings: mark?._count._all ?? 0,
      avg: mark?._avg.rating ?? 0
    };
  });
  type Stat = (typeof stats)[number];

  const slides: RecapSlide[] = [];
  // Тире не начинает строку: пробел перед ним — неразрывный.
  const glue = (text: string) => text.replaceAll(' — ', '\u00a0— ');
  const add = (slide: RecapSlide) => {
    slides.push({ ...slide, lines: slide.lines?.map(glue), pug: slide.pug && glue(slide.pug) });
  };
  const big = (value: number) => ({ value, text: whole.format(value) });

  // ---- Обложка ----------------------------------------------------------------
  const age = Math.round((noon(`${RECAP_YEAR}-12-31`).getTime() - noon(BORN).getTime()) / 86_400_000) + 1;
  add({ id: 'cover', tone: 'velvet', label: t('cover.label'), title: t('cover.title', { year: String(RECAP_YEAR) }), lines: [t('cover.line', { days: age })], cover: true });

  // ---- Обновы -----------------------------------------------------------------
  const months = [...new Set(patches.map((p) => p.date.slice(0, 7)))].sort().map((key) => ({ key, n: patches.filter((p) => p.date.startsWith(key)).length }));
  const most = Math.max(1, ...months.map((x) => x.n));
  add({
    id: 'patches',
    tone: 'night',
    label: t('patches.label'),
    big: big(patches.length),
    title: t('patches.title', { n: patches.length }),
    bars: months.map((x) => ({ label: monthName.format(noon(`${x.key}-15`)).toLocaleLowerCase(locale), text: whole.format(x.n), share: x.n / most })),
    pug: t('pug.patches')
  });

  // ---- Самый бешеный день -----------------------------------------------------
  const wild = top([...new Set(patches.map((p) => p.date))].map((key) => ({ key, list: patches.filter((p) => p.date === key) })), (d) => d.list.length);
  const before = wild && patches[patches.indexOf(wild.list[wild.list.length - 1]) + 1];
  if (wild && before && wild.list.length > 1) {
    add({
      id: 'wild',
      tone: 'wine',
      label: t('wild.label'),
      big: big(wild.list.length),
      title: t('wild.title', { n: wild.list.length }),
      lines: [t('wild.line', { date: dayOf(wild.key), from: before.version, to: wild.list[0].version })],
      pug: t('pug.wild')
    });
  }

  // ---- Что построили ----------------------------------------------------------
  add({
    id: 'built',
    tone: 'sky',
    label: t('built.label'),
    big: big(BUILT.length),
    title: t('built.title', { n: BUILT.length }),
    steps: BUILT.map(([key, date]) => ({ when: dayShort.format(noon(date)), what: t(`built.${key}`) }))
  });

  add({
    id: 'biggest',
    tone: 'dusk',
    label: t('biggest.label'),
    big: big(BIGGEST[0][2]),
    title: t('biggest.title', { n: BIGGEST[0][2] }),
    bars: BIGGEST.map(([key, version, lines]) => ({ label: `${t(`biggest.${key}`)}, ${version}`, text: whole.format(lines), share: lines / BIGGEST[0][2] })),
    pug: t('pug.biggest')
  });

  // ---- Кто виноват ------------------------------------------------------------
  const makers = stats.filter((s) => s.patches > 0).sort((a, b) => b.patches - a.patches);
  const testers = stats.filter((s) => s.patches === 0);
  if (makers.length > 0) {
    add({
      id: 'makers',
      tone: 'velvet',
      label: t('makers.label'),
      big: big(COMMITS),
      title: t('makers.title', { n: COMMITS }),
      bars: makers.map((s) => ({ label: s.person.name, person: s.person, text: t('count.patches', { n: s.patches }), share: s.patches / makers[0].patches })),
      lines: testers.length ? [t('makers.rest', { names: and.format(testers.map((s) => s.person.name)) })] : []
    });
  }

  // ---- Зал --------------------------------------------------------------------
  const tons = Math.round(sum(stats.map((s) => s.kg)) / 1000);
  if (tons >= 1) {
    const lifters = stats.filter((s) => s.kg > 0).sort((a, b) => b.kg - a.kg);
    const engines = Math.round(tons / LOCOMOTIVE_TONS);
    const record = heaviest.find((set) => kindOf(set.exercise) === 'weight');
    add({
      id: 'gym',
      tone: 'fir',
      label: t('gym.label'),
      big: big(tons),
      title: t('gym.title', { n: tons }),
      bars:
        lifters.length > 1
          ? lifters.map((s) => ({ label: s.person.name, person: s.person, text: t('gym.tons', { n: (s.kg >= 100_000 ? whole : tenth).format(s.kg / 1000) }), share: s.kg / lifters[0].kg }))
          : undefined,
      lines: [
        ...(engines >= 1 ? [t('gym.engines', { n: engines })] : []),
        ...(record
          ? [t('gym.record', { exercise: exerciseName(record.exercise, locale), weight: tidy(record.weight ?? 0, locale), reps: record.reps ?? 0, name: nameOf(record.session.userId) })]
          : [])
      ],
      pug: t('pug.gym')
    });
  }

  // ---- Кино -------------------------------------------------------------------
  const critics = stats.filter((s) => s.ratings > 0).sort((a, b) => b.avg - a.avg);
  const ratings = sum(critics.map((s) => s.ratings));
  if (ratings > 0) {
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
      big: big(ratings),
      title: t('cinema.title', { n: ratings }),
      // Полоска — средняя из десяти: та же цифра, что подписана справа.
      bars: critics.map((s) => ({ label: s.person.name, person: s.person, text: t('cinema.avg', { avg: tenth.format(s.avg) }), share: s.avg / 10 })),
      lines: [
        ...(tens.length ? [t('cinema.love', { titles: and.format(tens.map((r) => titleOf(r.titleId))) })] : []),
        ...(fightId && high && low
          ? [t('cinema.fight', { title: titleOf(fightId), a: nameOf(high.userId), high: tidy(high.rating ?? 0, locale), b: nameOf(low.userId), low: tidy(low.rating ?? 0, locale) })]
          : [])
      ],
      pug: t('pug.cinema')
    });
  }

  // ---- Игры -------------------------------------------------------------------
  const matches = sum(stats.map((s) => s.matches));
  if (matches > 0) {
    const players = stats.filter((s) => s.matches > 0).sort((a, b) => b.matches - a.matches);
    const hours = Math.round(sum(played.map((row) => row.seconds)) / 3600);
    const best = marathon[0];
    add({
      id: 'games',
      tone: 'night',
      label: t('games.label'),
      big: big(matches),
      title: t('games.title', { n: matches }),
      bars: players.map((s) => ({
        label: s.person.name,
        person: s.person,
        text: s.rate === null ? t('count.matches', { n: s.matches }) : `${t('count.matches', { n: s.matches })} · ${t('games.rate', { rate: s.rate })}`,
        share: s.matches / players[0].matches
      })),
      lines: [
        ...(hours >= 24 ? [t('games.hours', { h: hours, d: Math.round(hours / 24) })] : []),
        ...(best && best.n >= 10 ? [t('games.marathon', { name: nameOf(best.userId), n: best.n, date: dayOf(best.day) })] : [])
      ],
      pug: t('pug.games')
    });
  }

  // ---- Сводка -----------------------------------------------------------------
  /**
   * Титул каждому — один: по списку сверху вниз его берёт первый в нём, у кого
   * титула ещё нет. Поэтому никто не остаётся без награды и никто не забирает
   * две, а кому не досталось ничего — тень.
   */
  const ladder: [key: string, score: (s: Stat) => number][] = [
    ['hauler', (s) => (s.kg >= 5000 ? s.kg : 0)],
    ['builder', (s) => s.patches],
    ['critic', (s) => (s.ratings >= 20 ? 11 - s.avg : 0)],
    ['dota', (s) => s.dota],
    ['gamer', (s) => s.matches],
    ['fan', (s) => s.ratings]
  ];
  const won = new Map<string, string>();
  for (const [key, score] of ladder) {
    const winner = top(stats.filter((s) => !won.has(s.id) && score(s) > 0), score);
    // Титул — у лучшего из всех, а не у лучшего из оставшихся: «второй по доте» — не награда.
    if (winner && score(winner) >= 0.6 * Math.max(...stats.map(score))) won.set(winner.id, key);
  }
  const cell = (key: string, n: number): RecapCell[] => (n > 0 ? [{ value: whole.format(n), label: t(`cells.${key}`, { n }) }] : []);
  add({
    id: 'summary',
    tone: 'wine',
    label: t('summary.label'),
    title: t('summary.title', { year: String(RECAP_YEAR) }),
    poster: {
      cells: [
        ...cell('patches', patches.length),
        ...cell('commits', COMMITS),
        ...cell('built', BUILT.length),
        ...cell('tons', tons),
        ...cell('ratings', ratings),
        ...cell('matches', matches)
      ],
      awards: stats.map((s) => ({ person: s.person, title: t(`titles.${won.get(s.id) ?? 'lurker'}`) })),
      wish: t('summary.wish')
    },
    pug: t('pug.summary')
  });

  const words = ['dialog', 'close', 'next', 'prev', 'pause', 'play', 'again', 'hint'] as const;
  return {
    slides,
    words: Object.fromEntries(words.map((key) => [key, t(`words.${key}`, { year: String(RECAP_YEAR) })])) as RecapPayload['words']
  };
}

/** Вес и оценка: 82,5 — с запятой, 80 — без лишнего нуля. */
const tidy = (value: number, locale: Locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
