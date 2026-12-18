import 'server-only';

import { cache } from 'react';

import type { Locale } from '@/i18n/routing';
import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import { catalogNow, cinemaMembers, marksNow, seasonCounts, type CinemaMember } from './catalog';
import { recommend, type Mark, type RecommendInput, type Suggestion } from './engine';
import { isSeriesKind, typeOf, type TitleType } from './genres';
import { tasteStats } from './taste';
import type { Card, CardReason, ImportHistory, ProfileView, TitleLine } from './types';

/**
 * Кино для страницы и для мопса: карточки ленты, профиль, история импорта.
 * Окна (оценка, поиск, фильм) — `views-title.ts`, афиша — `views-afisha.ts`.
 * Рекомендатель считает по признакам в памяти; отсюда — только то, что
 * показывают глазами: названия на языке страницы, описания, постеры.
 */

type Local = Partial<Record<Locale, string>>;

/** Название на языке страницы. Украинцу без украинского — английское, потом русское. */
export function localName(row: { title: string; names: unknown }, locale: Locale): string {
  const names = (row.names ?? {}) as Local;
  return names[locale] ?? (locale === 'uk' ? (names.en ?? names.ru) : undefined) ?? names.en ?? row.title;
}

/**
 * Названия фильмов на английском — настройка человека (NellleT, 18 декабря
 * 2026: «некоторые фильмы я знаю только по-английски»). Лежит в `countdowns`
 * (`cinema-titles:<id>`, `en`), без миграции; нет строки — на языке сайта.
 * Касается только названий: описания и подписи остаются на языке страницы.
 * Один запрос на запрос страницы (`cache`).
 */
export const titlePrefOf = cache(async (userId: string | null): Promise<'site' | 'en'> => {
  if (!userId || !authConfigured()) return 'site';
  const row = await prisma.countdown.findUnique({ where: { key: `cinema-titles:${userId}` }, select: { label: true } });
  return row?.label === 'en' ? 'en' : 'site';
});

/** На каком языке человеку названия: английский по настройке, иначе язык страницы. */
export async function namesFor(userId: string | null, locale: Locale): Promise<Locale> {
  return (await titlePrefOf(userId)) === 'en' ? 'en' : locale;
}

export function localOverview(overviews: unknown, locale: Locale): string | null {
  const o = (overviews ?? {}) as Local;
  return o[locale] ?? o.en ?? (locale === 'uk' ? o.ru : undefined) ?? null;
}

export const CARD = {
  id: true,
  title: true,
  originalTitle: true,
  names: true,
  overviews: true,
  year: true,
  kind: true,
  genres: true,
  directors: true,
  writers: true,
  cast: true,
  countries: true,
  language: true,
  runtime: true,
  seasons: true,
  posterPath: true,
  backdropPath: true,
  trailers: true,
  imdbRating: true,
  imdbVotes: true,
  tmdbRating: true
} as const;

/**
 * Как звать человека в строке: по первому слову имени. Совпало первое слово у
 * двоих — целиком, иначе «тест 10 · тест 9» не разобрать, кто есть кто.
 */
export function shortNames(members: CinemaMember[]): Map<string, string> {
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;
  const count = new Map<string, number>();
  for (const m of members) count.set(first(m.displayName), (count.get(first(m.displayName)) ?? 0) + 1);
  return new Map(members.map((m) => [m.id, (count.get(first(m.displayName)) ?? 0) > 1 ? m.displayName : first(m.displayName)]));
}

/** Рейт подшара: среднее по тем из троих, кто оценил. */
export function podsharOf(titleId: string, marks: readonly Mark[], names: Map<string, string>) {
  const votes = marks
    .filter((m) => m.titleId === titleId && m.rating !== null)
    .map((m) => ({ name: names.get(m.userId) ?? '?', rating: Math.round((m.rating as number) * 10) / 10 }));
  const avg = votes.length ? votes.reduce((s, v) => s + v.rating, 0) / votes.length : null;
  return { avg, votes };
}

export async function cardsOf(picks: Suggestion[], locale: Locale, marks: readonly Mark[], members: CinemaMember[], nameLocale: Locale = locale): Promise<Card[]> {
  if (picks.length === 0) return [];
  const anchors = picks.flatMap((p) => p.reasons.flatMap((r) => (r.kind === 'anchor' || r.kind === 'audience' ? [r.titleId] : [])));
  const rows = await prisma.cinemaTitle.findMany({ where: { id: { in: [...new Set([...picks.map((p) => p.id), ...anchors])] } }, select: CARD });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const names = shortNames(members);

  return picks.flatMap((pick) => {
    const row = byId.get(pick.id);
    if (!row) return [];
    const reasons = pick.reasons.flatMap((r): CardReason[] => {
      switch (r.kind) {
        case 'friend': {
          const name = names.get(r.userId);
          return name ? [{ kind: 'friend', name, rating: r.rating, want: r.want }] : [];
        }
        case 'anchor':
        case 'audience': {
          const anchor = byId.get(r.titleId);
          return anchor ? [{ kind: r.kind, title: localName(anchor, nameLocale) }] : [];
        }
        default:
          return [r];
      }
    });
    const name = localName(row, nameLocale);
    return [
      {
        id: row.id,
        name,
        original: row.originalTitle && row.originalTitle !== name ? row.originalTitle : row.title !== name ? row.title : null,
        year: row.year,
        type: typeOf(row),
        kind: row.kind,
        genres: row.genres.slice(0, 3),
        directors: (row.directors.length ? row.directors : row.writers).slice(0, 2),
        cast: row.cast.slice(0, 3),
        overview: localOverview(row.overviews, locale),
        runtime: row.runtime,
        seasons: row.seasons,
        poster: row.posterPath,
        backdrop: row.backdropPath,
        trailers: row.trailers,
        imdb: row.imdbRating && row.imdbVotes ? { rating: row.imdbRating, votes: row.imdbVotes } : null,
        tmdb: row.tmdbRating,
        podshar: podsharOf(row.id, marks, names),
        reasons,
        explore: Boolean(pick.explore)
      }
    ];
  });
}

/** Сколько карточек отдавать за раз: на экране одна, следующие — уже без ожидания. */
export const FEED_SIZE = 10;

export async function feedFor(
  userId: string,
  locale: Locale,
  options: Pick<RecommendInput, 'shown' | 'filter'> & { count?: number } = {}
): Promise<Card[]> {
  if (!authConfigured()) return [];
  const [catalog, marks, members] = await Promise.all([catalogNow(), marksNow(), cinemaMembers()]);
  const picks = recommend(catalog, {
    userId,
    marks,
    now: Date.now(),
    count: options.count ?? FEED_SIZE,
    shown: options.shown,
    filter: options.filter
  });
  return cardsOf(picks, locale, marks, members, await namesFor(userId, locale));
}

export const LINE = { id: true, title: true, names: true, year: true, kind: true, genres: true, language: true, countries: true, originalTitle: true, posterPath: true } as const;

function lineOf(
  row: { id: string; title: string; names: unknown; year: number | null; kind: string; genres: string[]; language: string | null; countries: string[]; originalTitle: string | null; posterPath: string | null },
  locale: Locale,
  rating: number | null,
  podshar: number | null,
  seasons = 0
): TitleLine {
  return { id: row.id, name: localName(row, locale), year: row.year, type: typeOf(row), poster: row.posterPath, rating, podshar, seasons };
}

export async function profileFor(memberId: string, viewerId: string | null, locale: Locale): Promise<ProfileView | null> {
  if (!authConfigured()) return null;
  const [catalog, marks, members, profile] = await Promise.all([
    catalogNow(),
    marksNow(),
    cinemaMembers(),
    prisma.cinemaProfile.findUnique({ where: { userId: memberId }, select: { favoriteMovieId: true, favoriteSeriesId: true } })
  ]);
  const member = members.find((m) => m.id === memberId);
  if (!member) return null;
  // Названия — по настройке того, кто смотрит, а не хозяина профиля.
  const pref = await titlePrefOf(viewerId);
  const names: Locale = pref === 'en' ? 'en' : locale;

  const own = marks.filter((m) => m.userId === memberId);
  const stats = tasteStats(catalog, memberId, marks);

  // Рейт подшара для строк списков.
  const sums = new Map<string, { s: number; n: number }>();
  for (const m of marks) {
    if (m.rating === null) continue;
    const v = sums.get(m.titleId) ?? { s: 0, n: 0 };
    v.s += m.rating;
    v.n += 1;
    sums.set(m.titleId, v);
  }
  const podshar = (id: string) => {
    const v = sums.get(id);
    return v ? v.s / v.n : null;
  };

  const time = (m: Mark) => m.reactedAt ?? m.shownAt ?? 0;
  const rated = own.filter((m) => m.rating !== null);
  const bestIds = [...rated].sort((a, b) => (b.rating as number) - (a.rating as number)).slice(0, 12);
  const choiceIds = [...rated].sort((a, b) => (b.rating as number) - (a.rating as number)).slice(0, 400);
  const wantIds = own.filter((m) => m.want && !m.watched).sort((a, b) => time(b) - time(a)).slice(0, 40);
  const likedIds = own.filter((m) => m.reaction === 'like' && !m.watched && !m.want).sort((a, b) => time(b) - time(a)).slice(0, 20);

  // «Недавнее» — по дате оценки из базы: в метках рекомендателя её нет.
  const recentRows = await prisma.cinemaMark.findMany({
    where: { userId: memberId, OR: [{ rating: { not: null } }, { watched: true }] },
    orderBy: [{ ratedAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }],
    take: 12,
    select: { titleId: true, rating: true }
  });

  const ids = new Set([
    ...bestIds.map((m) => m.titleId),
    ...choiceIds.map((m) => m.titleId),
    ...wantIds.map((m) => m.titleId),
    ...likedIds.map((m) => m.titleId),
    ...recentRows.map((m) => m.titleId),
    ...(profile?.favoriteMovieId ? [profile.favoriteMovieId] : []),
    ...(profile?.favoriteSeriesId ? [profile.favoriteSeriesId] : [])
  ]);
  const [titleRows, seasonsRated] = await Promise.all([
    prisma.cinemaTitle.findMany({ where: { id: { in: [...ids] } }, select: LINE }),
    seasonCounts(memberId, [...ids])
  ]);
  const rows = new Map(titleRows.map((r) => [r.id, r]));
  const ratingOf = new Map(own.map((m) => [m.titleId, m.rating]));
  const line = (id: string) => {
    const row = rows.get(id);
    return row ? lineOf(row, names, ratingOf.get(id) ?? null, podshar(id), seasonsRated.get(id) ?? 0) : null;
  };
  const lines = (list: { titleId: string }[]) => list.map((m) => line(m.titleId)).filter((l): l is TitleLine => l !== null);

  const choices = lines(choiceIds);
  const isSeries = (id: string) => {
    const row = rows.get(id);
    return row ? isSeriesKind(row.kind) : false;
  };

  return {
    member: { id: member.id, handle: member.handle, name: member.displayName },
    mine: viewerId === memberId,
    names,
    titleLang: pref,
    stats,
    favourites: {
      movie: profile?.favoriteMovieId ? line(profile.favoriteMovieId) : null,
      series: profile?.favoriteSeriesId ? line(profile.favoriteSeriesId) : null
    },
    best: lines(bestIds),
    recent: lines(recentRows),
    want: lines(wantIds),
    liked: lines(likedIds),
    choices: {
      movie: choices.filter((c) => !isSeries(c.id) && c.type !== 'short'),
      series: choices.filter((c) => isSeries(c.id))
    },
    agreement: stats.agreement.map((a) => ({
      userId: a.userId,
      name: shortNames(members).get(a.userId) ?? '?',
      // Корреляция −1…1 → проценты 0…100; меньше пяти общих — не судим.
      percent: a.common >= 5 ? Math.round(((a.corr + 1) / 2) * 100) : null,
      common: a.common
    }))
  };
}

export async function importHistory(userId: string): Promise<ImportHistory> {
  if (!authConfigured()) return [];
  const rows = await prisma.cinemaImport.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 5 });
  return rows.map((r) => ({ source: r.source, rows: r.rows, saved: r.saved, at: r.createdAt.toISOString(), finished: Boolean(r.finishedAt) }));
}

/** Сколько ещё не дотянуто из TMDB у этого человека — кнопка «дотянуть» в импорте. */
export async function pendingFor(userId: string): Promise<{ enrich: number; catalog: number }> {
  if (!authConfigured()) return { enrich: 0, catalog: 0 };
  const [enrich, catalog] = await Promise.all([
    prisma.cinemaTitle.count({ where: { enrichedAt: null, marks: { some: { userId } } } }),
    prisma.cinemaTitle.count()
  ]);
  return { enrich, catalog };
}

export type { TitleType };

/**
 * Строка кино в пульте: что недавно оценил кто-то из своих — или сколько
 * в каталоге. Одна строка из базы, без рекомендателя: пульт открывается мгновенно.
 */
export async function cinemaPulse(userId: string, locale: Locale): Promise<{ name: string; title: string; rating: number } | { catalog: number }> {
  const week = new Date(Date.now() - 7 * 86_400_000);
  const last = await prisma.cinemaMark.findFirst({
    where: { userId: { not: userId }, rating: { not: null }, ratedAt: { gte: week } },
    orderBy: { ratedAt: 'desc' },
    select: { rating: true, user: { select: { displayName: true } }, title: { select: { title: true, names: true } } }
  });
  if (last?.rating) return { name: last.user.displayName.trim().split(/\s+/)[0].toLowerCase(), title: localName(last.title, await namesFor(userId, locale)), rating: last.rating };
  return { catalog: await prisma.cinemaTitle.count() };
}
