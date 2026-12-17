import 'server-only';

import type Anthropic from '@anthropic-ai/sdk';

import type { Locale } from '@/i18n/routing';
import { authConfigured } from '@/lib/auth/config';
import { prisma } from '@/lib/db';
import { catalogNow, cinemaMembers, findOrAddByTitle, marksNow, markFor, rateSeasonFor } from '@/lib/cinema/catalog';
import { recommend, type Catalog, type Mark, type Reason } from '@/lib/cinema/engine';
import { GENRES, isSeriesKind, typeOf, type TitleType } from '@/lib/cinema/genres';
import { tasteStats } from '@/lib/cinema/taste';
import { localName, shortNames } from '@/lib/cinema/views';

/**
 * Мопс-киношник: что он видит в кино и что может туда записать.
 *
 * Третья роль мопса, рядом с тренером в зале и помощником на остальном сайте
 * (решение NellleT от 15 декабря 2026): на странице кино он советчик — видит
 * вкус человека, ту же ленту рекомендаций, что и сам человек, оценки двух
 * других и общий каталог. Рекомендует он из рекомендателя (`cinema/engine.ts`),
 * а не из головы: одна и та же лента у кнопок и у мопса.
 *
 * Пишет только по прямой просьбе и только себе: «хочу глянуть», «смотрел»,
 * оценка — через те же функции, что кнопки ленты (`markFor`). Чужие метки
 * инструменту назвать нечем. Не больше `MAX_WRITES` за сообщение — это держит
 * `model.ts`.
 *
 * Всё, что вернули инструменты, едет в `<<<data>>>`: названия и описания
 * писали люди и TMDB, приказом они не бывают.
 */

const KIND_FILTERS = ['any', 'movie', 'series', 'anime', 'cartoon', 'doc'] as const;

const TASTE: Anthropic.Beta.BetaTool = {
  name: 'cinema_taste',
  description:
    "This person's film taste in detail: what they rated and how, by genre, director, actor, decade, country and type, " +
    'their favourites, best and latest ratings, their watch-later list. A summary is already under NOW; call this for more.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
  strict: true
};

const RECOMMEND: Anthropic.Beta.BetaTool = {
  name: 'cinema_recommend',
  description:
    'Picks for this person from the shared catalogue — the same engine as their feed: their taste, closeness to what they loved, ' +
    'the TMDB audience, and what the other two rated. Already-seen titles are never in it. Use it before recommending anything.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: [...KIND_FILTERS], description: 'any, movie, series, anime, cartoon (animation that is not anime), doc.' },
      genre: { type: 'string', enum: ['any', ...GENRES], description: 'One genre, or any.' },
      max_minutes: { type: 'integer', description: 'Longest runtime in minutes; 0 for no limit. For series it is one episode.' },
      count: { type: 'integer', description: 'How many, 1 to 10.' }
    },
    required: ['kind', 'genre', 'max_minutes', 'count'],
    additionalProperties: false
  },
  strict: true
};

const FRIENDS: Anthropic.Beta.BetaTool = {
  name: 'cinema_friends',
  description:
    'What the other two rated: how close their taste is to this person, what they rated lately, and their best titles this person has not seen.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
  strict: true
};

const SEARCH: Anthropic.Beta.BetaTool = {
  name: 'cinema_search',
  description:
    'Find titles in the shared catalogue by name (any language) or by a director or actor. Shows ids, the podshar rating and ' +
    "whether this person has seen it. Use it before saying anything about a specific title's ratings.",
  input_schema: {
    type: 'object',
    properties: { query: { type: 'string', description: 'A title, a part of one, or a person.' } },
    required: ['query'],
    additionalProperties: false
  },
  strict: true
};

/**
 * Одна запись на всё — «хочу глянуть», «убрать», «смотрел», «оценка». Без
 * `strict`: строгие схемы всех инструментов вместе упираются в потолок API
 * (так было у тренера), а вход всё равно проверяется ниже.
 */
const MARK: Anthropic.Beta.BetaTool = {
  name: 'cinema_mark',
  description:
    "Write to this person's own cinema marks — only when they ask: add to or remove from watch later, mark as seen, or rate 1–10. " +
    'Give the id from a cinema lookup; if the title is not in the catalogue, give its title and year instead and it will be looked up.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['want', 'unwant', 'watched', 'rate'] },
      id: { type: 'string', description: 'Catalogue id from cinema_recommend or cinema_search; empty if unknown.' },
      title: { type: 'string', description: 'Only when there is no id: the title as they said it.' },
      year: { type: 'integer', description: 'Release year if known, else 0.' },
      series: { type: 'boolean', description: 'True if it is a series.' },
      rating: { type: 'integer', description: '1–10 for rate, else 0.' },
      season: { type: 'integer', description: 'For rating one season of a series: its number. 0 rates the whole title. The series score becomes the average of the rated seasons.' }
    },
    required: ['action', 'id', 'title', 'year', 'series', 'rating', 'season']
  }
};

export const CINEMA_LOOKUP_TOOLS = [TASTE, RECOMMEND, FRIENDS, SEARCH];
export const CINEMA_WRITE_TOOLS = [MARK];

const LOOKUPS = new Set(CINEMA_LOOKUP_TOOLS.map((t) => t.name));
const WRITES = new Set(CINEMA_WRITE_TOOLS.map((t) => t.name));
export const isCinemaLookup = (name: string) => LOOKUPS.has(name);
export const isCinemaWrite = (name: string) => WRITES.has(name);

// ─── Чтение ─────────────────────────────────────────────────────────────────

type Line = { id: string; name: string; year: number | null; type: string; runtime: number | null };

async function linesOf(ids: string[], locale: Locale): Promise<Map<string, Line & { original: string; genres: string[]; directors: string[]; imdb: number | null }>> {
  const rows = await prisma.cinemaTitle.findMany({
    where: { id: { in: ids } },
    select: { id: true, title: true, names: true, year: true, kind: true, genres: true, language: true, countries: true, originalTitle: true, runtime: true, directors: true, writers: true, imdbRating: true }
  });
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: localName(r, locale),
        original: r.title,
        year: r.year,
        type: typeOf(r),
        runtime: r.runtime,
        genres: r.genres,
        directors: r.directors.length ? r.directors : r.writers,
        imdb: r.imdbRating
      }
    ])
  );
}

const say = (l: { name: string; original?: string; year: number | null; type: string }) =>
  `«${l.name}»${l.original && l.original !== l.name ? ` (${l.original})` : ''}${l.year ? `, ${l.year}` : ''}, ${l.type}`;

function podshar(titleId: string, marks: readonly Mark[], names: Map<string, string>) {
  const votes = marks.filter((m) => m.titleId === titleId && m.rating !== null);
  if (votes.length === 0) return 'none of the three has rated it';
  const avg = votes.reduce((s, m) => s + (m.rating as number), 0) / votes.length;
  return `podshar ${avg.toFixed(1)} (${votes.map((m) => `${names.get(m.userId) ?? '?'} ${m.rating}`).join(', ')})`;
}

function reasonText(r: Reason, cat: Catalog, names: Map<string, string>): string {
  const title = (id: string) => cat.titles[cat.byId.get(id) ?? -1]?.title ?? 'a title';
  switch (r.kind) {
    case 'friend':
      return r.rating !== null ? `${names.get(r.userId)} rated it ${r.rating}` : r.want ? `${names.get(r.userId)} wants to watch it too` : `${names.get(r.userId)} liked it in the feed`;
    case 'anchor':
      return `close to «${title(r.titleId)}», which they loved`;
    case 'audience':
      return `TMDB viewers who love «${title(r.titleId)}» watch this`;
    case 'person':
      return `${r.role} ${r.name}, one of theirs`;
    case 'genre':
      return `their genre: ${r.genre}`;
    case 'keyword':
      return `a theme they like: ${r.word}`;
    case 'country':
      return `films from ${r.code} work for them`;
    case 'language':
      return `they like films in language ${r.code}`;
    case 'decade':
      return `their decade: the ${r.decade}s`;
    case 'type':
      return `${r.type} is their thing`;
    case 'quality':
      return `${r.source} ${r.rating} from ${r.votes} votes`;
    case 'explore':
      return `scouting outside their usual: ${r.genre}`;
    case 'start':
      return 'a safe start: one of the best the others have';
  }
}

const KIND_MATCH: Record<(typeof KIND_FILTERS)[number], (kind: string, type: TitleType) => boolean> = {
  any: () => true,
  movie: (kind, type) => !isSeriesKind(kind) && type !== 'anime' && type !== 'cartoon' && type !== 'doc',
  series: (kind, type) => isSeriesKind(kind) && type !== 'anime',
  anime: (_kind, type) => type === 'anime',
  cartoon: (_kind, type) => type === 'cartoon',
  doc: (_kind, type) => type === 'doc'
};

async function picks(userId: string, input: Record<string, unknown>, locale: Locale): Promise<string> {
  const kind = KIND_FILTERS.includes(input.kind as never) ? (input.kind as (typeof KIND_FILTERS)[number]) : 'any';
  const genre = typeof input.genre === 'string' && input.genre !== 'any' ? input.genre : null;
  const maxMinutes = typeof input.max_minutes === 'number' && input.max_minutes > 0 ? input.max_minutes : null;
  const count = Math.max(1, Math.min(10, typeof input.count === 'number' ? Math.round(input.count) : 5));
  const [cat, marks, members] = await Promise.all([catalogNow(), marksNow(), cinemaMembers()]);
  const names = shortNames(members);
  const list = recommend(cat, {
    userId,
    marks,
    now: Date.now(),
    count,
    explore: false,
    filter: (t, type) =>
      KIND_MATCH[kind](t.kind, type) && (!genre || t.genres.includes(genre)) && (!maxMinutes || (t.runtime !== null && t.runtime <= maxMinutes))
  });
  if (list.length === 0) return 'Nothing in the shared catalogue fits that — say so. They can import more, or you can suggest something from your own knowledge, saying it is not in the catalogue.';
  const lines = await linesOf(list.map((p) => p.id), locale);
  return list
    .map((p, k) => {
      const l = lines.get(p.id);
      if (!l) return null;
      const minutes = l.runtime ? `, ${l.runtime} min${l.type === 'series' || l.type === 'anime' ? ' an episode' : ''}` : '';
      return `${k + 1}. [${p.id}] ${say(l)}${minutes}; ${l.genres.join(', ')}${l.directors.length ? `; by ${l.directors.join(', ')}` : ''}${l.imdb ? `; imdb ${l.imdb}` : ''}; ${podshar(p.id, marks, names)}. Why: ${p.reasons.map((r) => reasonText(r, cat, names)).join('; ')}`;
    })
    .filter(Boolean)
    .join('\n');
}

async function tasteOfPerson(userId: string, locale: Locale, short: boolean): Promise<string> {
  const [cat, marks, members, profile] = await Promise.all([
    catalogNow(),
    marksNow(),
    cinemaMembers(),
    prisma.cinemaProfile.findUnique({ where: { userId }, select: { favoriteMovieId: true, favoriteSeriesId: true } })
  ]);
  const names = shortNames(members);
  const stats = tasteStats(cat, userId, marks);
  if (stats.watched === 0 && stats.want === 0) return 'They have not rated or imported anything yet. Point them to the import tab (IMDb CSV or Letterboxd ZIP) or the feed.';
  const own = marks.filter((m) => m.userId === userId);
  const best = own.filter((m) => m.rating !== null).sort((a, b) => (b.rating as number) - (a.rating as number)).slice(0, short ? 8 : 20);
  const want = own.filter((m) => m.want && !m.watched).slice(0, short ? 6 : 20);
  const recent = await prisma.cinemaMark.findMany({
    where: { userId, rating: { not: null } },
    orderBy: [{ ratedAt: { sort: 'desc', nulls: 'last' } }],
    take: short ? 6 : 15,
    select: { titleId: true, rating: true }
  });
  const ids = [...best, ...want, ...recent].map((m) => m.titleId).concat([profile?.favoriteMovieId, profile?.favoriteSeriesId].filter((x): x is string => Boolean(x)));
  const lines = await linesOf(ids, locale);
  const t = (id: string) => (lines.get(id) ? say(lines.get(id) as Line) : '?');
  const slice = (list: { key: string; count: number; avg: number | null }[], n: number) =>
    list
      .slice(0, n)
      .map((s) => `${s.key} ${s.count}${s.avg !== null ? ` (${s.avg.toFixed(1)})` : ''}`)
      .join(', ');

  const out = [
    `rated ${stats.rated}${stats.mean !== null ? `, mean ${stats.mean.toFixed(1)}` : ''}; seen ${stats.watched}; watch later ${stats.want}; liked in the feed ${stats.liked}`,
    `types (count, avg): ${slice(stats.types, 6)}`,
    `genres (count, avg): ${slice(stats.genres, short ? 8 : 12)}`,
    stats.directors.length ? `directors: ${slice(stats.directors, short ? 5 : 8)}` : null,
    !short && stats.cast.length ? `actors: ${slice(stats.cast, 8)}` : null,
    `decades: ${slice(stats.decades, 10)}`,
    stats.countries.length ? `countries: ${slice(stats.countries, 6)}` : null,
    stats.themes.length ? `themes they rate high (TMDB keywords, count, avg): ${slice(stats.themes, short ? 6 : 12)}` : null,
    profile?.favoriteMovieId ? `favourite film: ${t(profile.favoriteMovieId)}` : null,
    profile?.favoriteSeriesId ? `favourite series: ${t(profile.favoriteSeriesId)}` : null,
    `best rated: ${best.map((m) => `${t(m.titleId)} ${m.rating}`).join('; ')}`,
    `latest ratings: ${recent.map((m) => `${t(m.titleId)} ${m.rating}`).join('; ')}`,
    want.length ? `watch later: ${want.map((m) => t(m.titleId)).join('; ')}` : null,
    `taste match with the others: ${stats.agreement.map((a) => `${names.get(a.userId)} ${a.common >= 5 ? `${Math.round(((a.corr + 1) / 2) * 100)}%` : 'too few in common'} (${a.common} in common)`).join(', ') || 'nobody else has ratings yet'}`
  ];
  return out.filter(Boolean).join('\n');
}

async function friends(userId: string, locale: Locale): Promise<string> {
  const [cat, marks, members] = await Promise.all([catalogNow(), marksNow(), cinemaMembers()]);
  const names = shortNames(members);
  const mine = new Set(marks.filter((m) => m.userId === userId && (m.watched || m.rating !== null)).map((m) => m.titleId));
  const stats = tasteStats(cat, userId, marks);
  const blocks: string[] = [];
  for (const member of members.filter((m) => m.id !== userId)) {
    const theirs = marks.filter((m) => m.userId === member.id && m.rating !== null);
    if (theirs.length === 0) {
      blocks.push(`${names.get(member.id)}: nothing rated yet.`);
      continue;
    }
    const recent = await prisma.cinemaMark.findMany({
      where: { userId: member.id, rating: { not: null } },
      orderBy: [{ ratedAt: { sort: 'desc', nulls: 'last' } }],
      take: 8,
      select: { titleId: true, rating: true }
    });
    const unseen = theirs.filter((m) => !mine.has(m.titleId)).sort((a, b) => (b.rating as number) - (a.rating as number)).slice(0, 8);
    const lines = await linesOf([...recent, ...unseen].map((m) => m.titleId), locale);
    const t = (id: string) => (lines.get(id) ? say(lines.get(id) as Line) : '?');
    const a = stats.agreement.find((x) => x.userId === member.id);
    blocks.push(
      [
        `${names.get(member.id)} — taste match ${a && a.common >= 5 ? `${Math.round(((a.corr + 1) / 2) * 100)}%` : 'unknown, too few in common'} (${a?.common ?? 0} in common)`,
        `  lately: ${recent.map((m) => `${t(m.titleId)} ${m.rating}`).join('; ')}`,
        `  their best that this person has not seen: ${unseen.map((m) => `[${m.titleId}] ${t(m.titleId)} ${m.rating}`).join('; ') || 'none'}`
      ].join('\n')
    );
  }
  return blocks.join('\n') || 'There is nobody else on the site yet.';
}

async function search(userId: string, query: string, locale: Locale): Promise<string> {
  const q = query.trim();
  if (q.length < 2) return 'The query is too short — ask what they meant.';
  // Названия на языках сайта лежат в JSON, люди — в массивах: одним запросом
  // по тексту всего этого. Сверху — самое известное.
  const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM cinema_titles
    WHERE title ILIKE ${like} OR "originalTitle" ILIKE ${like} OR names::text ILIKE ${like}
       OR array_to_string(directors, '|') ILIKE ${like} OR array_to_string("cast", '|') ILIKE ${like}
    ORDER BY coalesce("imdbVotes", 0) + coalesce("tmdbVotes", 0) * 20 DESC
    LIMIT 10`;
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return `Nothing called «${q}» in the shared catalogue. It is not there — do not invent its ratings. You can add it to watch later with cinema_mark by title.`;
  const [marks, members] = await Promise.all([marksNow(), cinemaMembers()]);
  const names = shortNames(members);
  const lines = await linesOf(ids, locale);
  return ids
    .map((id) => {
      const l = lines.get(id);
      if (!l) return null;
      const m = marks.find((x) => x.userId === userId && x.titleId === id);
      const theirs = m ? (m.rating !== null ? `they rated it ${m.rating}` : m.want ? 'on their watch-later list' : m.watched ? 'they have seen it' : m.reaction === 'dislike' ? 'they passed on it in the feed' : 'shown to them in the feed') : 'they have not marked it';
      return `[${id}] ${say(l)}${l.directors.length ? `, by ${l.directors.join(', ')}` : ''}; ${podshar(id, marks, names)}; ${theirs}`;
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * Сводка вкуса к каждому сообщению на странице кино — в хвост брифа, после
 * кеша (`live`), как дневник в зале: мопс отвечает с первого раза, без круга
 * за ней. С ней — пять верхних карточек его ленты прямо сейчас.
 */
export async function tasteNow(userId: string, locale: Locale): Promise<string | null> {
  if (!authConfigured()) return null;
  try {
    const [taste, top] = await Promise.all([tasteOfPerson(userId, locale, true), picks(userId, { kind: 'any', genre: 'any', max_minutes: 0, count: 5 }, locale)]);
    return `${taste}\ntop of their feed right now:\n${top}`;
  } catch (error) {
    console.warn('[podshar] сводка кино для брифа не собралась:', error);
    return null;
  }
}

export async function runCinemaLookup(name: string, input: unknown, userId: string, locale: Locale): Promise<string> {
  if (!authConfigured()) return 'There is no database here, so the cinema cannot be read. Say so.';
  const data = (input ?? {}) as Record<string, unknown>;
  try {
    if (name === 'cinema_recommend') return await picks(userId, data, locale);
    if (name === 'cinema_friends') return await friends(userId, locale);
    if (name === 'cinema_search') return await search(userId, typeof data.query === 'string' ? data.query : '', locale);
    return await tasteOfPerson(userId, locale, false);
  } catch (error) {
    console.warn(`[podshar] кино (${name}) не прочиталось:`, error);
    return 'The cinema could not be read just now. Say you could not see it — do not guess.';
  }
}

// ─── Запись ─────────────────────────────────────────────────────────────────

export async function runCinemaWrite(name: string, input: unknown, userId: string, locale: Locale): Promise<string> {
  if (!authConfigured()) return 'there is no database here, so nothing was written — say so.';
  const data = (input ?? {}) as Record<string, unknown>;
  const action = data.action;
  if (action !== 'want' && action !== 'unwant' && action !== 'watched' && action !== 'rate') return 'not written: the action was not one of want, unwant, watched, rate.';
  const rating = typeof data.rating === 'number' ? Math.round(data.rating) : 0;
  if (action === 'rate' && (rating < 1 || rating > 10)) return 'not written: a rating is a whole number from 1 to 10. Ask them for one.';
  try {
    let id = typeof data.id === 'string' ? data.id.trim() : '';
    if (id && !(await prisma.cinemaTitle.count({ where: { id } }))) id = '';
    if (!id) {
      const title = typeof data.title === 'string' ? data.title.trim().slice(0, 200) : '';
      if (!title) return 'not written: no id and no title. Look it up with cinema_search first.';
      const year = typeof data.year === 'number' && data.year > 1870 ? Math.round(data.year) : null;
      id = (await findOrAddByTitle(title, year, data.series === true)) ?? '';
      if (!id) return `not written: «${title}» is not in the shared catalogue, and it could not be found to add it. Say so.`;
    }
    const season = typeof data.season === 'number' && data.season >= 1 && data.season <= 99 ? Math.round(data.season) : 0;
    if (action === 'rate' && season) {
      const { mean, count } = await rateSeasonFor(userId, id, season, rating);
      const l = (await linesOf([id], locale)).get(id);
      return `Saved their rating of season ${season} of ${l ? say(l) : 'the series'}: ${rating} out of 10. The series now stands at ${mean.toFixed(1)}, the average of ${count} rated season(s). Read that back.`;
    }
    await markFor(userId, id, action === 'rate' ? { kind: 'rate', rating } : { kind: action }, 'pug');
    const lines = await linesOf([id], locale);
    const l = lines.get(id);
    const what = l ? say(l) : 'the title';
    console.log(`[podshar] мопс-киношник записал ${userId}: ${action} ${id}`);
    if (action === 'want') return `Added to their watch-later list: ${what}. Read that back.`;
    if (action === 'unwant') return `Removed from their watch-later list: ${what}. Read that back.`;
    if (action === 'watched') return `Saved as seen: ${what}. Read that back.`;
    return `Saved their rating: ${what} — ${rating} out of 10. Read that back.`;
  } catch (error) {
    console.warn(`[podshar] запись кино ${name} не прошла:`, error);
    return 'it did not save — say so plainly, and do not pretend it did.';
  }
}
