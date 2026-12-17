import 'server-only';

import type { Locale } from '@/i18n/routing';
import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import { catalogNow, cinemaMembers, marksNow, searchCatalog, seasonCounts, type CinemaMember } from './catalog';
import { recommend, type Mark, type RecommendInput, type Suggestion } from './engine';
import { isSeriesKind, typeOf, type TitleType } from './genres';
import { tasteStats } from './taste';
import type { AfishaLine, AfishaReason, AfishaShow, AfishaView, TitleInfo, Card, CardReason, FoundLine, ImportHistory, ProfileView, RateState, TitleLine } from './types';
import { CINEMAS, CINEMA_IDS, afishaSnapshots, type AfishaFilm } from './afisha';
import { details, refKey, searchMany, tmdbConfigured } from './tmdb';

/**
 * Кино для страницы и для мопса: карточки ленты, профиль, история импорта.
 * Рекомендатель считает по признакам в памяти; отсюда — только то, что
 * показывают глазами: названия на языке страницы, описания, постеры.
 */

type Local = Partial<Record<Locale, string>>;

/** Название на языке страницы. Украинцу без украинского — английское, потом русское. */
export function localName(row: { title: string; names: unknown }, locale: Locale): string {
  const names = (row.names ?? {}) as Local;
  return names[locale] ?? (locale === 'uk' ? (names.en ?? names.ru) : undefined) ?? names.en ?? row.title;
}

function localOverview(overviews: unknown, locale: Locale): string | null {
  const o = (overviews ?? {}) as Local;
  return o[locale] ?? o.en ?? (locale === 'uk' ? o.ru : undefined) ?? null;
}

const CARD = {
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

export async function cardsOf(picks: Suggestion[], locale: Locale, marks: readonly Mark[], members: CinemaMember[]): Promise<Card[]> {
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
          return anchor ? [{ kind: r.kind, title: localName(anchor, locale) }] : [];
        }
        default:
          return [r];
      }
    });
    const name = localName(row, locale);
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
  return cardsOf(picks, locale, marks, members);
}

const LINE = { id: true, title: true, names: true, year: true, kind: true, genres: true, language: true, countries: true, originalTitle: true, posterPath: true } as const;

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
    return row ? lineOf(row, locale, ratingOf.get(id) ?? null, podshar(id), seasonsRated.get(id) ?? 0) : null;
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
  if (last?.rating) return { name: last.user.displayName.trim().split(/\s+/)[0].toLowerCase(), title: localName(last.title, locale), rating: last.rating };
  return { catalog: await prisma.cinemaTitle.count() };
}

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
    name: localName(row, locale),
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
  const [ids, hits] = await Promise.all([
    searchCatalog(query, 8),
    withTmdb && tmdbConfigured() ? searchMany(query, locale, 8).catch((error) => (console.warn('[podshar] cinema search:', error), [])) : Promise.resolve([])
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
    const name = localName(row, locale);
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

// ─── Афиша ──────────────────────────────────────────────────────────────────

/**
 * Афиша для вкладки: снимки кинотеатров (`afisha.ts`), склеенные по фильму —
 * TMDB или название, — и с тем, что о фильме знают трое: кто хочет глянуть,
 * рейт подшара. Найденное в каталоге зовётся по-своему на языке страницы.
 */
export async function afishaFor(userId: string, locale: Locale): Promise<AfishaView> {
  const { cinemas, stale } = await afishaSnapshots();
  const groups = new Map<string, { film: AfishaFilm; shows: AfishaShow[] }>();
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9а-яё]+/g, '');
  for (const snap of cinemas) {
    const name = CINEMAS[snap.id]?.name ?? snap.id;
    for (const film of snap.films) {
      const k = film.tmdb ?? `t:${norm(film.original ?? film.title)}`;
      const g = groups.get(k) ?? { film, shows: [] };
      g.shows.push(...film.shows.map((s) => ({ ...s, cinema: snap.id, cinemaName: name, chain: CINEMAS[snap.id]?.kind ?? 'blue', film: film.key })));
      // Постер и рейтинг — у кого нашлись.
      if (!g.film.poster && film.poster) g.film = { ...g.film, poster: film.poster, rating: film.rating };
      if (!g.film.genres?.length && film.genres?.length) g.film = { ...g.film, genres: film.genres };
      groups.set(k, g);
    }
  }

  // Что из афиши уже есть в каталоге: по TMDB или по IMDb.
  const refs = [...groups.values()].flatMap(({ film }) => (film.tmdb ? [{ tmdbKind: film.tmdb[0] === 'm' ? 'movie' : 'tv', tmdbId: Number(film.tmdb.slice(1)) }] : []));
  const imdbs = [...groups.values()].flatMap(({ film }) => (film.imdb ? [film.imdb] : []));
  const [rows, members] = await Promise.all([
    refs.length || imdbs.length
      ? prisma.cinemaTitle.findMany({
          where: { OR: [...refs, ...(imdbs.length ? [{ imdbId: { in: imdbs } }] : [])] },
          select: { id: true, title: true, names: true, tmdbKind: true, tmdbId: true, imdbId: true }
        })
      : [],
    cinemaMembers()
  ]);
  const taste = await genreTaste(members.map((m) => m.id));
  const byRef = new Map<string, (typeof rows)[number]>(rows.flatMap((r) => (r.tmdbKind && r.tmdbId ? [[`${r.tmdbKind === 'movie' ? 'm' : 't'}${r.tmdbId}`, r] as const] : [])));
  const byImdb = new Map(rows.flatMap((r) => (r.imdbId ? [[r.imdbId, r] as const] : [])));
  const marks = rows.length
    ? await prisma.cinemaMark.findMany({ where: { titleId: { in: rows.map((r) => r.id) } }, select: { userId: true, titleId: true, want: true, rating: true } })
    : [];
  const names = shortNames(members);
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);

  const films = [...groups.entries()].map(([key, { film, shows }]): AfishaLine => {
    const row = (film.tmdb ? byRef.get(film.tmdb) : undefined) ?? (film.imdb ? byImdb.get(film.imdb) : undefined);
    const own = row ? marks.filter((m) => m.titleId === row.id) : [];
    const mine = own.find((m) => m.userId === userId);
    const wanters = own.filter((m) => m.userId !== userId && m.want).map((m) => names.get(m.userId) ?? '?');
    const rated = own.filter((m) => m.rating !== null);
    const avg = rated.length ? rated.reduce((s, m) => s + (m.rating as number), 0) / rated.length : null;
    const sorted = shows.sort((a, b) => a.at.localeCompare(b.at));
    const first = sorted[0]?.at.slice(0, 10) ?? today;
    // Новинка — премьера за последнюю неделю; «скоро» — первый сеанс через три дня и дальше.
    const fresh = film.premiere ? now - Date.parse(film.premiere) < 7 * 86_400_000 && Date.parse(film.premiere) <= now : false;
    const soon = Date.parse(first) - now > 3 * 86_400_000;
    const reasons: AfishaReason[] = [];
    if (mine?.want) reasons.push({ kind: 'mineWant' });
    if (wanters.length) reasons.push({ kind: 'want', names: wanters });
    if (avg !== null) reasons.push({ kind: 'podshar', avg });
    if (film.rating !== null && film.rating >= 7) reasons.push({ kind: 'rating', rating: film.rating });
    const genres = film.genres ?? [];
    const tasteOf = (id: string) => {
      const map = taste.get(id);
      const hits = map ? genres.map((g) => map.get(g)).filter((v): v is number => v !== undefined) : [];
      return hits.length ? hits.reduce((a, b) => a + b, 0) / hits.length : 0;
    };
    const tasteMe = tasteOf(userId);
    const tasteUs = members.reduce((sum, m) => sum + tasteOf(m.id), 0) / Math.max(1, members.length);
    if (tasteMe > 0.35 && !mine?.want) reasons.push({ kind: 'taste' });
    else if (tasteUs > 0.35 && !wanters.length) reasons.push({ kind: 'tasteUs' });
    if (soon) reasons.push({ kind: 'soon', day: first });
    else if (fresh) reasons.push({ kind: 'new' });
    const common = (film.rating !== null ? (film.rating - 6.5) * 0.5 : 0) + (fresh ? 0.5 : 0);
    const forMe = (mine?.want ? 6 : 0) + tasteMe * 2 + (mine?.rating != null ? -3 : 0) + common;
    const forUs = (mine?.want ? 4 : 0) + wanters.length * 4 + tasteUs * 2 + (avg !== null ? (avg - 6) * 0.5 : 0) + common;
    return {
      key,
      title: row ? localName(row, locale) : film.title,
      original: film.original && film.original !== film.title ? film.original : row && row.title !== localName(row, locale) ? row.title : null,
      minutes: film.minutes,
      poster: film.poster,
      id: row?.id ?? null,
      tmdb: film.tmdb,
      mine: { want: Boolean(mine?.want), rating: mine?.rating ?? null },
      reasons,
      genres,
      forMe,
      forUs,
      shows: sorted
    };
  });
  films.sort((a, b) => b.forUs - a.forUs || a.shows[0].at.localeCompare(b.shows[0].at));
  const fetched = cinemas.map((c) => c.fetchedAt).sort()[0] ?? null;
  return {
    films,
    cinemas: CINEMA_IDS.map((id) => ({ id, name: CINEMAS[id].name, site: CINEMAS[id].site, chain: CINEMAS[id].kind })),
    fetchedAt: fetched,
    stale
  };
}

// ─── Окно фильма ────────────────────────────────────────────────────────────

/**
 * Всё про тайтл для окна фильма. Из каталога — по id или по TMDB-ссылке, если
 * такой уже заведён; иначе — TMDB по нажатию (`details`), без записи в
 * каталог: открыть фильм из афиши ещё не значит его «подшарить».
 */
export async function titleInfoFor(userId: string, ask: { id?: string; tmdb?: string }, locale: Locale): Promise<TitleInfo | null> {
  if (!authConfigured()) return null;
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
    const name = localName(row, locale);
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
  const name = (d.names as Local)[locale] ?? d.names.en ?? d.title;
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

/**
 * Вкус по жанрам у каждого: насколько жанр выше своей средней оценки и
 * насколько часто его смотрят. От −1 до +1 примерно; жанр из одного-двух
 * тайтлов не в счёт. Для «рекомендуемого» в афише: у фильмов из кинотеатра
 * признаков рекомендателя нет — только жанры TMDB.
 */
async function genreTaste(userIds: string[]): Promise<Map<string, Map<string, number>>> {
  const [catalog, marks] = await Promise.all([catalogNow(), marksNow()]);
  const out = new Map<string, Map<string, number>>();
  for (const id of userIds) {
    const stats = tasteStats(catalog, id, marks);
    const mean = stats.mean ?? 7;
    const seen = Math.max(1, stats.watched);
    const map = new Map<string, number>();
    for (const g of stats.genres) {
      if (g.count < 3) continue;
      const quality = g.avg !== null ? (g.avg - mean) / 2 : 0;
      map.set(g.key, Math.max(-1, Math.min(1, quality + Math.min(1, (g.count / seen) * 2.5) * 0.5)));
    }
    out.set(id, map);
  }
  return out;
}
