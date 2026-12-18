import 'server-only';

import type { Locale } from '@/i18n/routing';
import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import { cinemaMembers, searchCatalog } from './catalog';
import { isSeriesKind, typeOf } from './genres';
import { details, refKey, searchMany, tmdbConfigured } from './tmdb';
import type { FoundLine, RateState, TitleInfo } from './types';
import { CARD, LINE, localName, localOverview, namesFor, podsharOf, shortNames } from './views';

/**
 * Что нужно окнам раздела: окно оценки (`rateStateFor`), поиск «найти и
 * оценить» (`findLinesFor`) и окно фильма (`titleInfoFor`). Все три — по
 * действию человека, TMDB — только отсюда и только по нажатию.
 */

type Local = Partial<Record<Locale, string>>;

// ─── Оценка и «найти и оценить» ─────────────────────────────────────────────

/** Что у человека стоит у тайтла — для окна оценки. Чужого не отдаёт: `userId` из сессии. */
export async function rateStateFor(userId: string, titleId: string, locale: Locale): Promise<RateState | null> {
  const [row, mark, seasons] = await Promise.all([
    prisma.cinemaTitle.findUnique({ where: { id: titleId }, select: { ...LINE, seasons: true } }),
    prisma.cinemaMark.findUnique({ where: { userId_titleId: { userId, titleId } }, select: { rating: true, watched: true, want: true } }),
    prisma.cinemaSeasonMark.findMany({ where: { userId, titleId }, select: { season: true, rating: true } })
  ]);
  if (!row) return null;
  return {
    id: row.id,
    name: localName(row, await namesFor(userId, locale)),
    year: row.year,
    type: typeOf(row),
    poster: row.posterPath,
    seasons: isSeriesKind(row.kind) ? (row.seasons ?? 0) : null,
    rating: mark?.rating ?? null,
    watched: Boolean(mark?.watched),
    want: Boolean(mark?.want),
    seasonRatings: Object.fromEntries(seasons.map((s) => [s.season, s.rating]))
  };
}

/**
 * Поиск «найти и оценить»: сначала каталог (названия на всех языках, как у
 * мопса), а по просьбе — и TMDB. Из TMDB отдаётся только то, чего в каталоге
 * ещё нет; заводится тайтл, только когда по строке нажали.
 */
export async function findLinesFor(userId: string, query: string, locale: Locale, withTmdb: boolean): Promise<{ local: FoundLine[]; remote: FoundLine[] }> {
  if (!authConfigured()) return { local: [], remote: [] };
  // Названия — по настройке человека: «по-английски» — и TMDB спрашивается по-английски.
  const nameLocale = await namesFor(userId, locale);
  const [ids, hits] = await Promise.all([
    searchCatalog(query, 8),
    withTmdb && tmdbConfigured() ? searchMany(query, nameLocale, 8).catch((error) => (console.warn('[podshar] cinema search:', error), [])) : Promise.resolve([])
  ]);
  // Что из найденного в TMDB уже лежит в каталоге — показывать как своё.
  const known = hits.length
    ? await prisma.cinemaTitle.findMany({
        where: { OR: hits.map((h) => ({ tmdbKind: h.ref.kind, tmdbId: h.ref.id })) },
        select: { id: true, tmdbKind: true, tmdbId: true }
      })
    : [];
  const knownBy = new Map(known.map((k) => [`${k.tmdbKind}:${k.tmdbId}`, k.id]));
  const localIds = [...new Set([...ids, ...known.map((k) => k.id)])];

  const [rows, marks] = await Promise.all([
    localIds.length ? prisma.cinemaTitle.findMany({ where: { id: { in: localIds } }, select: { ...LINE, originalTitle: true } }) : [],
    localIds.length ? prisma.cinemaMark.findMany({ where: { titleId: { in: localIds } }, select: { userId: true, titleId: true, rating: true, watched: true, want: true } }) : []
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const local = localIds.flatMap((id): FoundLine[] => {
    const row = byId.get(id);
    if (!row) return [];
    const mine = marks.find((m) => m.userId === userId && m.titleId === id);
    const rated = marks.filter((m) => m.titleId === id && m.rating !== null);
    const name = localName(row, nameLocale);
    return [
      {
        id,
        tmdb: null,
        name,
        original: row.originalTitle && row.originalTitle !== name ? row.originalTitle : null,
        year: row.year,
        series: isSeriesKind(row.kind),
        poster: row.posterPath,
        rating: mine?.rating ?? null,
        watched: Boolean(mine?.watched),
        want: Boolean(mine?.want),
        podshar: rated.length ? rated.reduce((s, m) => s + (m.rating as number), 0) / rated.length : null
      }
    ];
  });
  const remote = hits
    .filter((h) => !knownBy.has(`${h.ref.kind}:${h.ref.id}`))
    .map((h): FoundLine => ({
      id: null,
      tmdb: refKey(h.ref),
      name: h.title,
      original: h.original,
      year: h.year,
      series: h.ref.kind === 'tv',
      poster: h.poster,
      rating: null,
      watched: false,
      want: false,
      podshar: null
    }));
  return { local, remote };
}

// ─── Окно фильма ────────────────────────────────────────────────────────────

/**
 * Всё про тайтл для окна фильма. Из каталога — по id или по TMDB-ссылке, если
 * такой уже заведён; иначе — TMDB по нажатию (`details`), без записи в
 * каталог: открыть фильм из афиши ещё не значит его «подшарить».
 */
export async function titleInfoFor(userId: string, ask: { id?: string; tmdb?: string }, locale: Locale): Promise<TitleInfo | null> {
  if (!authConfigured()) return null;
  const nameLocale = await namesFor(userId, locale);
  const ref = ask.tmdb ? { kind: (ask.tmdb[0] === 'm' ? 'movie' : 'tv') as 'movie' | 'tv', id: Number(ask.tmdb.slice(1)) } : null;
  const row = await prisma.cinemaTitle.findFirst({
    where: ask.id ? { id: ask.id } : ref ? { tmdbKind: ref.kind, tmdbId: ref.id } : { id: '' },
    select: { ...CARD, writers: true, imdbId: true, tmdbKind: true, tmdbId: true }
  });

  if (row) {
    const [marks, members] = await Promise.all([
      prisma.cinemaMark.findMany({ where: { titleId: row.id }, select: { userId: true, rating: true, watched: true, want: true } }),
      cinemaMembers()
    ]);
    const names = shortNames(members);
    const mine = marks.find((m) => m.userId === userId);
    const name = localName(row, nameLocale);
    return {
      id: row.id,
      tmdb: row.tmdbKind && row.tmdbId ? refKey({ kind: row.tmdbKind as 'movie' | 'tv', id: row.tmdbId }) : null,
      name,
      original: row.originalTitle && row.originalTitle !== name ? row.originalTitle : row.title !== name ? row.title : null,
      year: row.year,
      type: typeOf(row),
      series: isSeriesKind(row.kind),
      genres: row.genres,
      runtime: row.runtime,
      seasons: row.seasons,
      directors: row.directors,
      writers: row.writers.slice(0, 3),
      cast: row.cast.slice(0, 8),
      countries: row.countries,
      overview: localOverview(row.overviews, locale),
      poster: row.posterPath,
      backdrop: row.backdropPath,
      trailer: row.trailers[0] ?? null,
      imdbId: row.imdbId,
      imdb: row.imdbRating && row.imdbVotes ? { rating: row.imdbRating, votes: row.imdbVotes } : null,
      tmdbRating: row.tmdbRating,
      podshar: podsharOf(row.id, marks.map((m) => ({ ...m, titleId: row.id, reaction: null, reactedAt: null, shownAt: null, shows: 0 })), names),
      wants: marks.filter((m) => m.userId !== userId && m.want).map((m) => names.get(m.userId) ?? '?'),
      mine: { rating: mine?.rating ?? null, watched: Boolean(mine?.watched), want: Boolean(mine?.want) }
    };
  }

  if (!ref || !tmdbConfigured()) return null;
  const d = await details(ref).catch(() => null);
  if (!d) return null;
  const name = (d.names as Local)[nameLocale] ?? d.names.en ?? d.title;
  return {
    id: null,
    tmdb: refKey(ref),
    name,
    original: d.originalTitle && d.originalTitle !== name ? d.originalTitle : null,
    year: d.year,
    type: typeOf({ kind: d.kind, genres: d.genres, language: d.language, countries: d.countries }),
    series: isSeriesKind(d.kind),
    genres: d.genres,
    runtime: d.runtime,
    seasons: d.seasons,
    directors: d.directors,
    writers: d.writers.slice(0, 3),
    cast: d.cast.slice(0, 8),
    countries: d.countries,
    overview: (d.overviews as Local)[locale] ?? d.overviews.en ?? null,
    poster: d.posterPath,
    backdrop: d.backdropPath,
    trailer: d.trailers[0] ?? null,
    imdbId: d.imdbId,
    imdb: null,
    tmdbRating: d.rating,
    podshar: { avg: null, votes: [] },
    wants: [],
    mine: { rating: null, watched: false, want: false }
  };
}
