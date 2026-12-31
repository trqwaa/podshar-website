import 'server-only';

import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import { SKIP_DAYS, buildCatalog, ratingStats, wantedRefs, type Catalog, type Features, type Mark, type Reaction } from './engine';
import { isSeriesKind, matchKeyOf, type Kind } from './genres';
import type { ImportRow, ImportSource } from './parse';
import { addPoints, isSilent } from './points';
import { details, findByImdb, mapLimit, refKey, searchByTitle, tmdbConfigured, type TmdbRef, type TmdbTitle } from './tmdb';
import type { View } from './wire';

/**
 * Каталог кино в базе: чтение для рекомендателя, запись импорта и ленты.
 *
 * Функции с `userId` в аргументах живут здесь, а не в `'use server'`-файле:
 * каждый экспорт того файла — открытый POST, и браузер писал бы в чужие метки.
 * Действия (`actions.ts`) и мопс (`assistant/cinema.ts`) зовут эти функции с
 * человеком из сессии.
 */

// ─── Чтение для рекомендателя ───────────────────────────────────────────────

const FEATURES = {
  id: true,
  kind: true,
  title: true,
  originalTitle: true,
  year: true,
  genres: true,
  keywords: true,
  directors: true,
  writers: true,
  cast: true,
  countries: true,
  language: true,
  runtime: true,
  collection: true,
  imdbRating: true,
  imdbVotes: true,
  tmdbRating: true,
  tmdbVotes: true,
  tmdbKind: true,
  tmdbId: true,
  recs: true,
  updatedAt: true
} satisfies Prisma.CinemaTitleSelect;

type FeatureRow = Prisma.CinemaTitleGetPayload<{ select: typeof FEATURES }>;

const toFeatures = (row: FeatureRow): Features => ({
  ...row,
  tmdb: row.tmdbKind && row.tmdbId ? refKey({ kind: row.tmdbKind as 'movie' | 'tv', id: row.tmdbId }) : null
});

/**
 * Каталог и метки — в памяти процесса, из базы — только то, что изменилось.
 *
 * Лента зовёт рекомендатель каждые несколько карточек, и в это же время
 * каталог растёт (`stockFor`), а метки пишутся. Перечитывать всё на каждую
 * правку — мегабайты из базы за вечер, поэтому берутся строки, правленные с
 * прошлого раза, с нахлёстом `OVERLAP_MS`: часы у базы и у функции свои, и
 * строка могла доехать позже соседней. Удаление так не увидеть — его выдаёт
 * счёт строк: не сошёлся — читается всё заново.
 */
const OVERLAP_MS = 60_000;

type Memory<Row> = { rows: Map<string, Row>; at: number };

async function refreshed<Row extends { updatedAt: Date }>(
  memory: Memory<Row> | null,
  keyOf: (row: Row) => string,
  read: (since: Date | null) => Promise<Row[]>,
  count: () => Promise<number>
): Promise<{ memory: Memory<Row>; changed: Row[] | 'all' }> {
  const newest = (rows: Iterable<Row>, from: number) => {
    let at = from;
    for (const row of rows) at = Math.max(at, row.updatedAt.getTime());
    return at;
  };
  if (memory) {
    const [delta, n] = await Promise.all([read(new Date(memory.at - OVERLAP_MS)), count()]);
    const changed = delta.filter((row) => memory.rows.get(keyOf(row))?.updatedAt.getTime() !== row.updatedAt.getTime());
    if (changed.length === 0 && memory.rows.size === n) return { memory, changed: [] };
    // Новая карта, а не правка старой: ею ещё может считать соседний запрос.
    const rows = new Map(memory.rows);
    for (const row of changed) rows.set(keyOf(row), row);
    if (rows.size === n) return { memory: { rows, at: newest(changed, memory.at) }, changed };
  }
  const all = await read(null);
  return { memory: { rows: new Map(all.map((row) => [keyOf(row), row])), at: newest(all, 0) }, changed: 'all' };
}

let titlesSeen: Memory<FeatureRow> | null = null;
let built: { from: Memory<FeatureRow>; catalog: Catalog } | null = null;

/** Признаки всего каталога. Описаний на четырёх языках здесь нет — их читает только карточка (`cardRows`). */
export async function catalogNow(): Promise<Catalog> {
  if (!authConfigured()) return buildCatalog([]);
  const { memory, changed } = await refreshed(
    titlesSeen,
    (row) => row.id,
    (since) => prisma.cinemaTitle.findMany({ where: since ? { updatedAt: { gte: since } } : undefined, select: FEATURES }),
    () => prisma.cinemaTitle.count()
  );
  titlesSeen = memory;
  if (changed === 'all') cards.clear();
  else for (const row of changed) cards.delete(row.id);
  if (built?.from !== memory) built = { from: memory, catalog: buildCatalog([...memory.rows.values()].map(toFeatures)) };
  return built.catalog;
}

const MARK = { userId: true, titleId: true, rating: true, watched: true, want: true, reaction: true, reactedAt: true, shownAt: true, shows: true, updatedAt: true } as const;
type MarkRow = Prisma.CinemaMarkGetPayload<{ select: typeof MARK }>;
let marksSeen: Memory<MarkRow> | null = null;

/** Метки всех троих — узко, только то, что нужно рекомендателю. */
export async function marksNow(): Promise<Mark[]> {
  if (!authConfigured()) return [];
  const { memory } = await refreshed(
    marksSeen,
    (row) => `${row.userId}:${row.titleId}`,
    (since) => prisma.cinemaMark.findMany({ where: since ? { updatedAt: { gte: since } } : undefined, select: MARK }),
    () => prisma.cinemaMark.count()
  );
  marksSeen = memory;
  return Array.from(memory.rows.values(), ({ updatedAt: _, ...m }) => ({
    ...m,
    reaction: (m.reaction as Reaction | null) ?? null,
    reactedAt: m.reactedAt?.getTime() ?? null,
    shownAt: m.shownAt?.getTime() ?? null
  }));
}

/** Что показывает карточка ленты. */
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
export type CardRow = Prisma.CinemaTitleGetPayload<{ select: typeof CARD }>;
const cards = new Map<string, CardRow>();

/**
 * Строки карточек — тоже из памяти. Хвост ленты пересчитывается каждые
 * несколько карточек и наполовину состоит из тех же тайтлов, а строка с
 * описаниями на четырёх языках — три килобайта. Правка тайтла выбивает его
 * отсюда в `catalogNow`, поэтому звать после него.
 */
export async function cardRows(ids: string[]): Promise<Map<string, CardRow>> {
  const missing = [...new Set(ids)].filter((id) => !cards.has(id));
  if (missing.length) {
    for (const row of await prisma.cinemaTitle.findMany({ where: { id: { in: missing } }, select: CARD })) cards.set(row.id, row);
  }
  return new Map(ids.flatMap((id) => (cards.has(id) ? [[id, cards.get(id) as CardRow]] : [])));
}

export type CinemaMember = { id: string; handle: string; displayName: string };

export async function cinemaMembers(): Promise<CinemaMember[]> {
  if (!authConfigured()) return [];
  return prisma.user.findMany({ select: { id: true, handle: true, displayName: true }, orderBy: { createdAt: 'asc' } });
}

/** Чей профиль открыт: по хендлу из адреса, иначе свой. Как `?who=` в зале — только чтение. */
export function pickMember(members: CinemaMember[], who: string | undefined, selfId: string | null) {
  const asked = who ? members.find((m) => m.handle.toLowerCase() === who.toLowerCase()) : undefined;
  const self = members.find((m) => m.id === selfId) ?? null;
  const member = asked ?? self;
  return { member, mine: Boolean(member && selfId && member.id === selfId) };
}

// ─── Метки ──────────────────────────────────────────────────────────────────

export type MarkAction =
  | { kind: 'like' | 'dislike' | 'skip' | 'shown' | 'want' | 'unwant' | 'watched' }
  | { kind: 'rate'; rating: number };

/**
 * Одно действие человека с тайтлом. Каждое двигает `shownAt` — это и есть
 * «недавно показанное» для ленты, без отдельного журнала показов.
 */
export async function markFor(userId: string, titleId: string, action: MarkAction, source: string) {
  const now = new Date();
  const shown = { shownAt: now, shows: { increment: 1 } };
  let data: Prisma.CinemaMarkUpdateInput;
  switch (action.kind) {
    case 'like':
    case 'dislike':
    case 'skip':
      data = { reaction: action.kind, reactedAt: now, ...shown };
      break;
    case 'shown':
      data = shown;
      break;
    case 'want':
      data = { want: true, reactedAt: now, ...shown };
      break;
    case 'unwant':
      data = { want: false };
      break;
    case 'watched':
      data = { watched: true, want: false, ...shown };
      break;
    case 'rate':
      data = { rating: action.rating, ratedAt: now, watched: true, want: false, ...shown };
      break;
  }
  const create: Prisma.CinemaMarkUncheckedCreateInput = {
    userId,
    titleId,
    source,
    shows: action.kind === 'unwant' ? 0 : 1,
    shownAt: action.kind === 'unwant' ? null : now,
    ...(action.kind === 'like' || action.kind === 'dislike' || action.kind === 'skip' ? { reaction: action.kind, reactedAt: now } : {}),
    ...(action.kind === 'want' ? { want: true, reactedAt: now } : {}),
    ...(action.kind === 'watched' ? { watched: true } : {}),
    ...(action.kind === 'rate' ? { rating: action.rating, ratedAt: now, watched: true } : {})
  };
  return prisma.cinemaMark.upsert({
    where: { userId_titleId: { userId, titleId } },
    create,
    update: { ...data, source }
  });
}

/**
 * Показы ленты с тихими баллами (`points.ts`) — одной записью на всю пачку:
 * лента копит их по несколько карточек. Явное — оценку, «хочу», «смотрел»,
 * «зашло», «не зашло» и свежее «мимо» — баллы не трогают ни здесь, ни в самом
 * SQL: пока пачка ехала, человек мог нажать кнопку.
 */
export async function recordViews(userId: string, views: readonly View[], source = 'feed'): Promise<number> {
  const points = new Map<string, number>();
  // Дважды в одной пачке (вернулся к карточке) — складываем, место — последнее.
  for (const v of views) {
    const before = points.get(v.id) ?? 0;
    points.delete(v.id);
    points.set(v.id, before + v.points);
  }
  const ids = [...points.keys()];
  if (ids.length === 0) return 0;
  const now = Date.now();
  // «Мимо» вышло из силы — тайтл снова в ленте, и баллы пишутся поверх.
  const expired = new Date(now - SKIP_DAYS * 86_400_000);
  const known = new Map(
    (await prisma.cinemaMark.findMany({ where: { userId, titleId: { in: ids } }, select: { titleId: true, reaction: true, reactedAt: true } })).map((m) => [m.titleId, m])
  );
  const rows = ids.map((id, k) => {
    const m = known.get(id);
    const over = m?.reaction === 'skip' && (m.reactedAt?.getTime() ?? 0) < expired.getTime();
    // Время — по порядку просмотра: заход восстанавливается по нему.
    return { id, reaction: addPoints(over ? 'pass2' : m?.reaction, points.get(id) as number), at: new Date(now - (ids.length - 1 - k)).toISOString() };
  });
  return prisma.$executeRaw`
    INSERT INTO cinema_marks ("userId", "titleId", reaction, "shownAt", shows, source, "updatedAt")
    SELECT ${userId}, t.id, r.reaction, r.at::timestamp, 1, ${source}, now()
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(id text, reaction text, at text)
    JOIN cinema_titles t ON t.id = r.id
    ON CONFLICT ("userId", "titleId") DO UPDATE SET
      reaction = CASE
        WHEN cinema_marks.rating IS NOT NULL OR cinema_marks.watched OR cinema_marks.want
          OR cinema_marks.reaction IN ('like', 'dislike')
          OR (cinema_marks.reaction = 'skip' AND cinema_marks."reactedAt" > ${expired.toISOString()}::timestamp)
        THEN cinema_marks.reaction ELSE EXCLUDED.reaction END,
      "shownAt" = EXCLUDED."shownAt",
      shows = cinema_marks.shows + 1,
      "updatedAt" = now()`;
}

/**
 * Оценка одного сезона. Общая оценка сериала у человека — среднее по всем его
 * оценённым сезонам, без округления: 8 и 9 — это 8.5. Её и видят лента,
 * профиль и рейт подшара.
 */
export async function rateSeasonFor(userId: string, titleId: string, season: number, rating: number, source = 'feed') {
  await prisma.cinemaSeasonMark.upsert({
    where: { userId_titleId_season: { userId, titleId, season } },
    create: { userId, titleId, season, rating },
    update: { rating, ratedAt: new Date() }
  });
  const seasons = await prisma.cinemaSeasonMark.findMany({ where: { userId, titleId }, select: { rating: true } });
  const mean = seasons.reduce((sum, s) => sum + s.rating, 0) / seasons.length;
  await markFor(userId, titleId, { kind: 'rate', rating: Math.round(mean * 100) / 100 }, source);
  return { mean, count: seasons.length };
}

/** Сколько сезонов человек оценил у тайтлов — для «средняя по N сезонам». */
export async function seasonCounts(userId: string, titleIds: string[]): Promise<Map<string, number>> {
  if (titleIds.length === 0) return new Map();
  const rows = await prisma.cinemaSeasonMark.groupBy({ by: ['titleId'], where: { userId, titleId: { in: titleIds } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.titleId, r._count._all]));
}

/** Снять оценку и просмотр — из профиля, если промахнулся. Оценки сезонов — тоже. */
export async function clearMarkFor(userId: string, titleId: string) {
  await prisma.cinemaSeasonMark.deleteMany({ where: { userId, titleId } });
  await prisma.cinemaMark.updateMany({
    where: { userId, titleId },
    data: { rating: null, ratedAt: null, watched: false, reaction: null, reactedAt: null }
  });
}

/**
 * «Смотрел без оценки» поверх оценки: оценка и сезоны снимаются, просмотр
 * остаётся. Промахнулся оценкой, но смотрел — это не то же, что «снять».
 */
export async function unrateFor(userId: string, titleId: string) {
  await prisma.cinemaSeasonMark.deleteMany({ where: { userId, titleId } });
  await markFor(userId, titleId, { kind: 'watched' }, 'manual');
  await prisma.cinemaMark.updateMany({ where: { userId, titleId }, data: { rating: null, ratedAt: null } });
}

/**
 * Каталог по названию на любом языке сайта и по людям — для мопса и для
 * «найти и оценить» в профиле. Названия на языках лежат в JSON, люди — в
 * массивах: одним запросом по тексту всего этого. Сверху — самое известное.
 */
export async function searchCatalog(query: string, limit = 10): Promise<string[]> {
  // «ё» и «е» — одна буква: «зеленая миля» должна найти «Зелёную милю».
  const q = query.trim().replace(/ё/g, 'е').replace(/Ё/g, 'Е');
  if (q.length < 2) return [];
  const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM cinema_titles
    WHERE translate(title, 'ёЁ', 'еЕ') ILIKE ${like} OR translate("originalTitle", 'ёЁ', 'еЕ') ILIKE ${like}
       OR translate(names::text, 'ёЁ', 'еЕ') ILIKE ${like}
       OR array_to_string(directors, '|') ILIKE ${like} OR array_to_string("cast", '|') ILIKE ${like}
    ORDER BY coalesce("imdbVotes", 0) + coalesce("tmdbVotes", 0) * 20 DESC
    LIMIT ${limit}`;
  return rows.map((r) => r.id);
}

// ─── Импорт ─────────────────────────────────────────────────────────────────

/**
 * Пачка строк импорта: тайтлы в каталог, метки человеку.
 *
 * Повторный импорт обновляет, а не задваивает: тайтл IMDb узнаётся по tt-номеру,
 * Letterboxd — по ссылке на фильм или по названию с годом, метка — по паре
 * человек–тайтл. Новая оценка перекрывает старую; строки без оценки чужую
 * оценку не стирают.
 */
export async function saveImportRows(userId: string, source: ImportSource, rows: ImportRow[]): Promise<{ saved: number }> {
  const titleIds = source === 'imdb' ? await imdbTitles(rows) : source === 'letterboxd' ? await letterboxdTitles(rows) : await mixedTitles(rows, source);

  const values = rows.flatMap((row, k) => {
    const titleId = titleIds[k];
    if (!titleId) return [];
    return [
      {
        title: titleId,
        rating: row.rating ?? null,
        rated: row.ratedAt ?? null,
        watched: row.watched,
        want: row.want && !row.watched,
        reaction: row.liked ? 'like' : null,
        reacted: row.liked ? (row.ratedAt ?? null) : null
      }
    ];
  });
  // Один и тот же тайтл дважды в пачке (две строки IMDb на одну серию с
  // разными номерами, склеенные TMDB) — оставляем последнюю.
  const unique = [...new Map(values.map((v) => [v.title, v])).values()];
  if (unique.length === 0) return { saved: 0 };

  await prisma.$executeRaw`
    INSERT INTO cinema_marks ("userId", "titleId", rating, "ratedAt", watched, want, reaction, "reactedAt", source, shows, "updatedAt")
    SELECT ${userId}, r.title, r.rating, r.rated::timestamp, r.watched, r.want, r.reaction, r.reacted::timestamp, ${source}, 0, now()
    FROM jsonb_to_recordset(${JSON.stringify(unique)}::jsonb)
      AS r(title text, rating int, rated text, watched bool, want bool, reaction text, reacted text)
    ON CONFLICT ("userId", "titleId") DO UPDATE SET
      rating = COALESCE(EXCLUDED.rating, cinema_marks.rating),
      "ratedAt" = CASE WHEN EXCLUDED.rating IS NOT NULL THEN COALESCE(EXCLUDED."ratedAt", cinema_marks."ratedAt") ELSE cinema_marks."ratedAt" END,
      watched = cinema_marks.watched OR EXCLUDED.watched,
      want = CASE WHEN cinema_marks.watched OR EXCLUDED.watched THEN false ELSE cinema_marks.want OR EXCLUDED.want END,
      reaction = COALESCE(EXCLUDED.reaction, cinema_marks.reaction),
      "reactedAt" = COALESCE(EXCLUDED."reactedAt", cinema_marks."reactedAt"),
      source = EXCLUDED.source,
      "updatedAt" = now()`;
  return { saved: unique.length };
}

const EMPTY = { genres: [], keywords: [], directors: [], writers: [], cast: [], countries: [], recs: [], trailers: [] };

async function imdbTitles(rows: ImportRow[]): Promise<(string | null)[]> {
  const ids = [...new Set(rows.map((r) => r.imdbId).filter((id): id is string => Boolean(id)))];
  const known = new Map(
    (await prisma.cinemaTitle.findMany({ where: { imdbId: { in: ids } }, select: { id: true, imdbId: true } })).map((t) => [t.imdbId, t.id])
  );
  const fresh = rows.filter((r) => r.imdbId && !known.has(r.imdbId));
  if (fresh.length) {
    await prisma.cinemaTitle.createMany({
      data: [...new Map(fresh.map((r) => [r.imdbId, r])).values()].map((r) => ({
        ...EMPTY,
        imdbId: r.imdbId,
        kind: r.kind,
        title: r.title,
        originalTitle: r.originalTitle ?? null,
        year: r.year ?? null,
        matchKey: matchKeyOf(r.title, r.year),
        genres: r.genres ?? [],
        directors: r.directors ?? [],
        runtime: r.runtime ?? null,
        imdbRating: r.imdbRating ?? null,
        imdbVotes: r.imdbVotes ?? null,
        source: 'imdb'
      })),
      skipDuplicates: true
    });
  }
  // Рейтинг IMDb свежий в каждой выгрузке — обновляем, но только то, что
  // сдвинулось: лишняя правка сбрасывает кеш признаков у ленты.
  const fresher = rows.filter((r) => r.imdbId && known.has(r.imdbId) && r.imdbRating !== undefined);
  if (fresher.length) {
    await prisma.$executeRaw`
      UPDATE cinema_titles AS t SET "imdbRating" = v.rating, "imdbVotes" = v.votes, "updatedAt" = now()
      FROM jsonb_to_recordset(${JSON.stringify(fresher.map((r) => ({ imdb: r.imdbId, rating: r.imdbRating, votes: r.imdbVotes ?? null })))}::jsonb)
        AS v(imdb text, rating float8, votes int)
      WHERE t."imdbId" = v.imdb AND (t."imdbRating" IS DISTINCT FROM v.rating OR t."imdbVotes" IS DISTINCT FROM v.votes)`;
  }
  const all = new Map(
    (await prisma.cinemaTitle.findMany({ where: { imdbId: { in: ids } }, select: { id: true, imdbId: true } })).map((t) => [t.imdbId, t.id])
  );
  return rows.map((r) => (r.imdbId ? (all.get(r.imdbId) ?? null) : null));
}

/**
 * Кинопоиск, Shikimori, MyAnimeList, Trakt: у строки бывает номер IMDb
 * (Trakt, иногда Кинопоиск), номер TMDB (Trakt) или только название с годом.
 * Каждой — свой путь, ответ — в исходном порядке. С номером TMDB тайтл
 * заводится сразу с ним: «дотянуть» не ищет по названию.
 */
async function mixedTitles(rows: ImportRow[], source: ImportSource): Promise<(string | null)[]> {
  const out: (string | null)[] = rows.map(() => null);
  const byImdb = rows.flatMap((r, k) => (r.imdbId ? [k] : []));
  const byTmdb = rows.flatMap((r, k) => (!r.imdbId && r.tmdb ? [k] : []));
  const byName = rows.flatMap((r, k) => (!r.imdbId && !r.tmdb ? [k] : []));

  if (byImdb.length) {
    const ids = await imdbTitles(byImdb.map((k) => rows[k]));
    byImdb.forEach((k, i) => (out[k] = ids[i]));
  }
  if (byTmdb.length) {
    const refs = byTmdb.map((k) => ({ k, kind: rows[k].tmdb?.[0] === 't' ? 'tv' : 'movie', id: Number(rows[k].tmdb?.slice(1)) }));
    const find = () => prisma.cinemaTitle.findMany({ where: { OR: refs.map((r) => ({ tmdbKind: r.kind, tmdbId: r.id })) }, select: { id: true, tmdbKind: true, tmdbId: true } });
    let known = await find();
    const have = new Set(known.map((t) => `${t.tmdbKind}:${t.tmdbId}`));
    const fresh = refs.filter((r) => !have.has(`${r.kind}:${r.id}`));
    if (fresh.length) {
      await prisma.cinemaTitle.createMany({
        data: [...new Map(fresh.map((r) => [`${r.kind}:${r.id}`, r])).values()].map((r) => {
          const row = rows[r.k];
          return { ...EMPTY, tmdbKind: r.kind, tmdbId: r.id, kind: row.kind, title: row.title, year: row.year ?? null, matchKey: matchKeyOf(row.title, row.year), source };
        }),
        skipDuplicates: true
      });
      known = await find();
    }
    const map = new Map(known.map((t) => [`${t.tmdbKind}:${t.tmdbId}`, t.id]));
    for (const r of refs) out[r.k] = map.get(`${r.kind}:${r.id}`) ?? null;
  }
  if (byName.length) {
    const ids = await letterboxdTitles(byName.map((k) => rows[k]), source);
    byName.forEach((k, i) => (out[k] = ids[i]));
  }
  return out;
}

/** По названию с годом (и ссылке Letterboxd, если есть) — Letterboxd и все, у кого номеров нет. */
async function letterboxdTitles(rows: ImportRow[], source: ImportSource = 'letterboxd'): Promise<(string | null)[]> {
  const uris = [...new Set(rows.map((r) => r.letterboxdUri).filter((u): u is string => Boolean(u)))];
  const keys = [...new Set(rows.map((r) => matchKeyOf(r.title, r.year)))];
  const [byUri, byKey] = await Promise.all([
    prisma.cinemaTitle.findMany({ where: { letterboxdUri: { in: uris } }, select: { id: true, letterboxdUri: true } }),
    prisma.cinemaTitle.findMany({
      where: { matchKey: { in: keys } },
      select: { id: true, matchKey: true, letterboxdUri: true },
      orderBy: { createdAt: 'asc' }
    })
  ]);
  const uriMap = new Map(byUri.map((t) => [t.letterboxdUri, t.id]));
  const keyMap = new Map<string, { id: string; letterboxdUri: string | null }>();
  for (const t of byKey) if (t.matchKey && !keyMap.has(t.matchKey)) keyMap.set(t.matchKey, t);

  // Сначала то, что уже есть; новые тайтлы — одной пачкой, а не запросом на
  // каждую строку: первый импорт Letterboxd — сотни новых фильмов на пачку.
  const out: (string | null)[] = rows.map(() => null);
  const fresh = new Map<string, ImportRow>();
  const links: { id: string; uri: string }[] = [];
  rows.forEach((row, k) => {
    const key = matchKeyOf(row.title, row.year);
    const known = (row.letterboxdUri && uriMap.get(row.letterboxdUri)) || keyMap.get(key)?.id;
    if (!known) {
      if (!fresh.has(key)) fresh.set(key, row);
      return;
    }
    // Нашли по названию тайтл из IMDb — запомним и ссылку Letterboxd.
    const hit = keyMap.get(key);
    if (row.letterboxdUri && hit && hit.id === known && !hit.letterboxdUri && !uriMap.has(row.letterboxdUri)) {
      links.push({ id: known, uri: row.letterboxdUri });
      uriMap.set(row.letterboxdUri, known);
      hit.letterboxdUri = row.letterboxdUri;
    }
    out[k] = known;
  });
  await Promise.all(links.map((l) => prisma.cinemaTitle.update({ where: { id: l.id }, data: { letterboxdUri: l.uri } }).catch(() => undefined)));

  if (fresh.size) {
    const created = await prisma.cinemaTitle.createManyAndReturn({
      data: [...fresh.entries()].map(([key, row]) => ({
        ...EMPTY,
        letterboxdUri: row.letterboxdUri && !uriMap.has(row.letterboxdUri) ? row.letterboxdUri : null,
        kind: row.kind,
        title: row.title,
        originalTitle: row.originalTitle ?? null,
        year: row.year ?? null,
        matchKey: key,
        genres: row.genres ?? [],
        source
      })),
      skipDuplicates: true,
      select: { id: true, matchKey: true }
    });
    for (const t of created) if (t.matchKey) keyMap.set(t.matchKey, { id: t.id, letterboxdUri: null });
    rows.forEach((row, k) => {
      if (!out[k]) out[k] = keyMap.get(matchKeyOf(row.title, row.year))?.id ?? null;
    });
  }
  return out;
}

export async function startImport(userId: string, source: ImportSource, rows: number) {
  return prisma.cinemaImport.create({ data: { userId, source, rows }, select: { id: true } });
}

export async function finishImport(userId: string, id: string, saved: number, skipped: number) {
  await prisma.cinemaImport.updateMany({ where: { id, userId }, data: { saved, skipped, finishedAt: new Date() } });
}

// ─── TMDB: дотянуть и склеить ───────────────────────────────────────────────

/** Сколько тайтлов дотягивать за один вызов: десяток секунд функции с запасом. */
export const ENRICH_BATCH = 16;

/** Поля тайтла из ответа TMDB. Жанры — объединением с IMDb: один и тот же фильм из двух выгрузок должен совпасть. */
function tmdbFields(d: TmdbTitle, before: { kind: string; genres: string[]; directors: string[]; runtime: number | null; year: number | null }) {
  const kind: Kind = d.ref.kind === 'tv' ? d.kind : before.kind === 'short' || before.kind === 'tvmovie' || before.kind === 'special' ? (before.kind as Kind) : 'movie';
  const year = before.year ?? d.year;
  return {
    tmdbKind: d.ref.kind,
    tmdbId: d.ref.id,
    kind,
    title: d.title,
    originalTitle: d.originalTitle,
    year,
    matchKey: matchKeyOf(d.title, year),
    names: d.names,
    overviews: d.overviews,
    genres: [...new Set([...before.genres, ...d.genres])],
    keywords: d.keywords,
    directors: d.directors.length ? d.directors : before.directors,
    writers: d.writers,
    cast: d.cast,
    countries: d.countries,
    language: d.language,
    runtime: d.runtime ?? before.runtime,
    seasons: d.seasons,
    collection: d.collection,
    posterPath: d.posterPath,
    backdropPath: d.backdropPath,
    trailers: d.trailers,
    tmdbRating: d.rating,
    tmdbVotes: d.votes,
    popularity: d.popularity,
    recs: d.recs,
    enrichedAt: new Date(),
    tmdbMissing: false
  };
}

const isUnique = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Дотянуть из TMDB пачку тайтлов, начиная с меток этого человека.
 *
 * Тайтл без номера TMDB ищется: IMDb — по tt-номеру, Letterboxd — по названию
 * и году. Если найденный номер уже есть у другого тайтла (один фильм пришёл и
 * из IMDb, и из Letterboxd) — склеиваем в него, метки переезжают.
 */
export async function enrichFor(userId: string, limit = ENRICH_BATCH): Promise<{ done: number; left: number }> {
  if (!tmdbConfigured()) return { done: 0, left: 0 };
  const select = { id: true, imdbId: true, tmdbKind: true, tmdbId: true, kind: true, title: true, year: true, genres: true, directors: true, runtime: true } as const;
  let batch = await prisma.cinemaTitle.findMany({
    where: { enrichedAt: null, marks: { some: { userId } } },
    select,
    take: limit,
    orderBy: { createdAt: 'asc' }
  });
  if (batch.length === 0) batch = await prisma.cinemaTitle.findMany({ where: { enrichedAt: null }, select, take: limit, orderBy: { createdAt: 'asc' } });

  await mapLimit(batch, 6, async (t) => {
    try {
      const ref: TmdbRef | null =
        t.tmdbKind && t.tmdbId
          ? { kind: t.tmdbKind as 'movie' | 'tv', id: t.tmdbId }
          : t.imdbId
            ? await findByImdb(t.imdbId, isSeriesKind(t.kind))
            : // Вид бывает неизвестен (Shikimori не говорит, фильм это или сериал):
              // не нашли как одно — ищем как другое.
              ((await searchByTitle(t.title, t.year, isSeriesKind(t.kind))) ?? (await searchByTitle(t.title, t.year, !isSeriesKind(t.kind))));
      const d = ref ? await details(ref) : null;
      if (!d) {
        await prisma.cinemaTitle.update({ where: { id: t.id }, data: { enrichedAt: new Date(), tmdbMissing: true } });
        return;
      }
      await applyTmdb(t.id, d);
    } catch (error) {
      // Сбой сети или TMDB — не «не нашли»: тайтл остаётся недотянутым и
      // попадёт в следующую пачку, а браузер перестаёт звать, если пачки не
      // двигают счёт. Любая другая ошибка — на нашей стороне, и повторять её
      // бесполезно: тайтл помечается ненайденным, иначе он вечно стоял бы
      // первым в очереди.
      const message = error instanceof Error ? error.message : String(error);
      console.warn('[podshar] cinema enrich:', t.id, message);
      const transient = error instanceof TypeError || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) || /^tmdb \d/.test(message);
      if (!transient) await prisma.cinemaTitle.update({ where: { id: t.id }, data: { enrichedAt: new Date(), tmdbMissing: true } }).catch(() => undefined);
    }
  });

  const left = await prisma.cinemaTitle.count({ where: { enrichedAt: null, marks: { some: { userId } } } });
  return { done: batch.length, left };
}

/** Положить ответ TMDB в тайтл — или склеить тайтл с тем, у кого этот номер уже есть. */
async function applyTmdb(id: string, d: TmdbTitle) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const self = await prisma.cinemaTitle.findUnique({ where: { id }, select: { id: true, imdbId: true, kind: true, genres: true, directors: true, runtime: true, year: true } });
    if (!self) return;
    const owner =
      (await prisma.cinemaTitle.findUnique({ where: { tmdbKind_tmdbId: { tmdbKind: d.ref.kind, tmdbId: d.ref.id } }, select: { id: true } })) ??
      (d.imdbId && d.imdbId !== self.imdbId ? await prisma.cinemaTitle.findUnique({ where: { imdbId: d.imdbId }, select: { id: true } }) : null);
    try {
      if (owner && owner.id !== self.id) {
        const target = await prisma.cinemaTitle.findUnique({ where: { id: owner.id }, select: { kind: true, genres: true, directors: true, runtime: true, year: true, enrichedAt: true } });
        await mergeTitles(self.id, owner.id);
        if (target && !target.enrichedAt) await prisma.cinemaTitle.update({ where: { id: owner.id }, data: tmdbFields(d, target) });
        return;
      }
      await prisma.cinemaTitle.update({
        where: { id: self.id },
        data: { ...tmdbFields(d, self), ...(!self.imdbId && d.imdbId ? { imdbId: d.imdbId } : {}) }
      });
      return;
    } catch (error) {
      // Двое в одной пачке нашли один и тот же номер — второй склеится на повторе.
      if (!isUnique(error) || attempt > 0) throw error;
    }
  }
}

/**
 * Склеить два тайтла в один: метки, любимое и номера переезжают в `intoId`.
 * Оценка — более свежая, просмотр — «или», «хочу» — пока не посмотрел.
 */
export async function mergeTitles(fromId: string, intoId: string) {
  await prisma.$transaction(async (tx) => {
    const [from, into] = await Promise.all([
      tx.cinemaTitle.findUnique({ where: { id: fromId }, select: { imdbId: true, letterboxdUri: true, marks: true } }),
      tx.cinemaTitle.findUnique({ where: { id: intoId }, select: { imdbId: true, letterboxdUri: true, marks: true } })
    ]);
    if (!from || !into) return;
    const theirs = new Map(into.marks.map((m) => [m.userId, m]));
    for (const m of from.marks) {
      const other = theirs.get(m.userId);
      if (!other) {
        await tx.cinemaMark.create({ data: { ...m, titleId: intoId, updatedAt: undefined } });
        continue;
      }
      const newer = (m.ratedAt?.getTime() ?? 0) >= (other.ratedAt?.getTime() ?? 0) ? m : other;
      const rating = newer.rating ?? (newer === m ? other.rating : m.rating);
      const watched = m.watched || other.watched || rating !== null;
      await tx.cinemaMark.update({
        where: { userId_titleId: { userId: m.userId, titleId: intoId } },
        data: {
          rating,
          ratedAt: newer.ratedAt ?? other.ratedAt ?? m.ratedAt,
          watched,
          want: !watched && (m.want || other.want),
          // Сказанное явно сильнее тихих баллов, с какой бы стороны ни пришло.
          reaction: other.reaction && !isSilent(other.reaction) ? other.reaction : m.reaction && !isSilent(m.reaction) ? m.reaction : (other.reaction ?? m.reaction),
          reactedAt: other.reactedAt ?? m.reactedAt,
          shows: m.shows + other.shows,
          shownAt: [m.shownAt, other.shownAt].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null
        }
      });
    }
    await tx.cinemaProfile.updateMany({ where: { favoriteMovieId: fromId }, data: { favoriteMovieId: intoId } });
    await tx.cinemaProfile.updateMany({ where: { favoriteSeriesId: fromId }, data: { favoriteSeriesId: intoId } });
    await tx.cinemaTitle.delete({ where: { id: fromId } });
    const keep: Prisma.CinemaTitleUpdateInput = {};
    if (!into.imdbId && from.imdbId) keep.imdbId = from.imdbId;
    if (!into.letterboxdUri && from.letterboxdUri) keep.letterboxdUri = from.letterboxdUri;
    if (Object.keys(keep).length) await tx.cinemaTitle.update({ where: { id: intoId }, data: keep });
  });
}

// ─── Соседи: чтобы лента не кончалась ───────────────────────────────────────

/** Сколько соседей брать у одного любимого тайтла: первые в списке TMDB самые надёжные. */
const NEIGHBOURS_PER_TITLE = 6;
/** Сколько любимых тайтлов человека разворачивать в соседей. Держит размер каталога. */
const LOVED_LIMIT = 60;
export const EXPAND_BATCH = 12;

/**
 * Соседи того, что человеку зашло: первые рекомендации TMDB у его любимых
 * тайтлов, которых ещё нет в каталоге. Становятся частью общего каталога —
 * «подшаренного», но не всего imdb: только рядом с тем, что любит кто-то из троих.
 */
export async function expandFor(userId: string, limit = EXPAND_BATCH): Promise<{ added: number; left: number }> {
  if (!tmdbConfigured()) return { added: 0, left: 0 };
  const marks = await prisma.cinemaMark.findMany({
    where: { userId },
    select: { titleId: true, rating: true, want: true, reaction: true }
  });
  const { mean, sd } = ratingStats(marks.map((m) => ({ ...m, userId, watched: true, reactedAt: null, shownAt: null, shows: 0, reaction: null })));
  const bar = Math.max(8, mean + 0.5 * sd);
  const loved = marks
    .filter((m) => (m.rating !== null && m.rating >= bar) || m.reaction === 'like' || m.want)
    .sort((a, b) => (b.rating ?? 7.5) - (a.rating ?? 7.5))
    .slice(0, LOVED_LIMIT)
    .map((m) => m.titleId);

  const todo = await prisma.cinemaTitle.findMany({
    where: { id: { in: loved }, expandedAt: null, enrichedAt: { not: null } },
    select: { id: true, recs: true }
  });
  if (todo.length === 0) return { added: 0, left: 0 };

  const wanted = [...new Set(todo.flatMap((t) => t.recs.slice(0, NEIGHBOURS_PER_TITLE)))];
  const known = await knownRefs(wanted);
  const missing = wanted.filter((key) => !known.has(key)).slice(0, limit);

  const added = await addByRefs(missing, 'neighbour');

  // Тайтл развёрнут, когда все его первые соседи в каталоге (или их не нашлось).
  const nowKnown = await knownRefs(wanted);
  const attempted = new Set(missing);
  const done = todo.filter((t) => t.recs.slice(0, NEIGHBOURS_PER_TITLE).every((key) => nowKnown.has(key) || attempted.has(key))).map((t) => t.id);
  if (done.length) await prisma.cinemaTitle.updateMany({ where: { id: { in: done } }, data: { expandedAt: new Date() } });

  return { added, left: todo.length - done.length };
}

async function knownRefs(keys: string[]): Promise<Set<string>> {
  const refs = keys.map(parseRef).filter((r): r is TmdbRef => r !== null);
  if (refs.length === 0) return new Set();
  const rows = await prisma.cinemaTitle.findMany({
    where: { OR: refs.map((r) => ({ tmdbKind: r.kind, tmdbId: r.id })) },
    select: { tmdbKind: true, tmdbId: true }
  });
  return new Set(rows.map((r) => refKey({ kind: r.tmdbKind as 'movie' | 'tv', id: r.tmdbId as number })));
}

const parseRef = (key: string): TmdbRef | null => {
  const m = key.match(/^([mt])(\d+)$/);
  return m ? { kind: m[1] === 'm' ? 'movie' : 'tv', id: Number(m[2]) } : null;
};

/** Номера, по которым уже ходили и тайтла не вышло: удалён у TMDB или склеился с другим. */
const tried = new Set<string>();

/** Завести тайтлы по номерам TMDB целиком, с людьми и переводами. */
async function addByRefs(keys: string[], source: string): Promise<number> {
  const found = await mapLimit(keys, 6, async (key) => {
    const ref = parseRef(key);
    try {
      const title = ref ? await details(ref) : null;
      tried.add(key);
      return title;
    } catch (error) {
      console.warn('[podshar] cinema neighbour:', key, error instanceof Error ? error.message : error);
      return null;
    }
  });
  let added = 0;
  for (const d of found) {
    if (!d) continue;
    const created = await addTmdbTitle(d, source).catch((error) => {
      if (!isUnique(error)) console.warn('[podshar] cinema add:', error);
      return null;
    });
    if (created) added += 1;
  }
  return added;
}

async function addTmdbTitle(d: TmdbTitle, source: string): Promise<string | null> {
  // Тот же фильм мог прийти из IMDb и ещё не дотянуться — склеим по tt-номеру.
  if (d.imdbId) {
    const same = await prisma.cinemaTitle.findUnique({ where: { imdbId: d.imdbId }, select: { id: true, kind: true, genres: true, directors: true, runtime: true, year: true, enrichedAt: true } });
    if (same) {
      if (!same.enrichedAt) await prisma.cinemaTitle.update({ where: { id: same.id }, data: tmdbFields(d, same) });
      return same.id;
    }
  }
  const created = await prisma.cinemaTitle.create({
    data: {
      ...EMPTY,
      ...tmdbFields(d, { kind: d.kind, genres: [], directors: [], runtime: null, year: null }),
      imdbId: d.imdbId,
      source
    },
    select: { id: true }
  });
  return created.id;
}

/** Больше этого каталог сам не растёт: признаки всех тайтлов держит в памяти каждая функция. */
const STOCK_LIMIT = 4000;
/** Сколько тайтлов приносит один поход: секунда с небольшим, после ответа. */
const STOCK_BATCH = 12;
const stocking = new Map<string, Promise<number>>();

/**
 * Запас ленты: рядом с любимым осталось мало непоказанного — позвать соседей
 * (`wantedRefs`). Раньше соседей приносили только импорт и «зашло», и у того,
 * кто всё оценил, лента упиралась в дно. Один поход за раз на человека; хватает
 * запаса — не стоит ничего, кроме счёта в памяти.
 */
export function stockFor(userId: string): Promise<number> {
  const going = stocking.get(userId);
  if (going) return going;
  const run = (async () => {
    if (!tmdbConfigured()) return 0;
    const [catalog, marks] = await Promise.all([catalogNow(), marksNow()]);
    if (catalog.titles.length >= STOCK_LIMIT) return 0;
    const refs = wantedRefs(catalog, { userId, marks, now: Date.now() }, STOCK_BATCH + tried.size).filter((ref) => !tried.has(ref));
    return refs.length ? addByRefs(refs.slice(0, STOCK_BATCH), 'neighbour') : 0;
  })().finally(() => stocking.delete(userId));
  stocking.set(userId, run);
  return run;
}

/** Соседи одного тайтла — после «зашло», «хочу» или высокой оценки в ленте. */
export async function expandTitle(titleId: string, count = 4): Promise<number> {
  if (!tmdbConfigured()) return 0;
  const t = await prisma.cinemaTitle.findUnique({ where: { id: titleId }, select: { recs: true, expandedAt: true } });
  if (!t || t.expandedAt || t.recs.length === 0) return 0;
  const wanted = t.recs.slice(0, count);
  const known = await knownRefs(wanted);
  const added = await addByRefs(wanted.filter((k) => !known.has(k)), 'neighbour');
  await prisma.cinemaTitle.update({ where: { id: titleId }, data: { expandedAt: new Date() } });
  return added;
}

/**
 * Найти и завести тайтл по названию — для мопса: «добавь дюну в хочу глянуть»,
 * когда её ещё нет в каталоге. Сначала каталог, потом TMDB.
 */
export async function findOrAddByTitle(query: string, year: number | null, series: boolean): Promise<string | null> {
  const key = matchKeyOf(query, year ?? undefined);
  const local = await prisma.cinemaTitle.findFirst({
    where: year ? { matchKey: key } : { title: { equals: query, mode: 'insensitive' } },
    select: { id: true }
  });
  if (local) return local.id;
  if (!tmdbConfigured()) return null;
  const ref = (await searchByTitle(query, year, series)) ?? (series ? null : await searchByTitle(query, year, true));
  if (!ref) return null;
  const existing = await prisma.cinemaTitle.findUnique({ where: { tmdbKind_tmdbId: { tmdbKind: ref.kind, tmdbId: ref.id } }, select: { id: true } });
  if (existing) return existing.id;
  const d = await details(ref);
  return d ? addTmdbTitle(d, 'pug') : null;
}

/**
 * Завести тайтл по ссылке TMDB — из поиска «найти и оценить»: человек выбрал
 * строку из списка TMDB, а в каталоге её ещё нет. Уже есть — тот же id.
 */
export async function addTmdbRef(ref: TmdbRef): Promise<string | null> {
  if (!tmdbConfigured()) return null;
  const existing = await prisma.cinemaTitle.findUnique({ where: { tmdbKind_tmdbId: { tmdbKind: ref.kind, tmdbId: ref.id } }, select: { id: true } });
  if (existing) return existing.id;
  const d = await details(ref);
  return d ? addTmdbTitle(d, 'search') : null;
}

/**
 * Ролик не играет — правообладатель запретил показ на чужих сайтах или в
 * стране. Вычёркиваем ключ, чтобы плеер не пробовал его ни у кого из троих.
 */
export async function dropTrailer(titleId: string, key: string) {
  const row = await prisma.cinemaTitle.findUnique({ where: { id: titleId }, select: { trailers: true } });
  if (!row || !row.trailers.includes(key)) return;
  await prisma.cinemaTitle.update({ where: { id: titleId }, data: { trailers: row.trailers.filter((k) => k !== key) } });
}
