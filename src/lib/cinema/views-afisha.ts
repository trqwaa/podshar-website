import 'server-only';

import type { Locale } from '@/i18n/routing';
import { prisma } from '@/lib/db';
import { CINEMAS, CINEMA_IDS, afishaSnapshots, type AfishaFilm } from './afisha';
import { catalogNow, cinemaMembers, marksNow } from './catalog';
import { tasteStats } from './taste';
import type { AfishaLine, AfishaReason, AfishaShow, AfishaView } from './types';
import { localName, namesFor, shortNames } from './views';

// ─── Афиша ──────────────────────────────────────────────────────────────────

/**
 * Афиша для вкладки: снимки кинотеатров (`afisha.ts`), склеенные по фильму —
 * TMDB или название, — и с тем, что о фильме знают трое: кто хочет глянуть,
 * рейт подшара. Найденное в каталоге зовётся по-своему на языке страницы.
 */
export async function afishaFor(userId: string, locale: Locale): Promise<AfishaView> {
  const nameLocale = await namesFor(userId, locale);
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
      title: row ? localName(row, nameLocale) : film.title,
      original: film.original && film.original !== film.title ? film.original : row && row.title !== localName(row, nameLocale) ? row.title : null,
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
