'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { readSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { routing, type Locale } from '@/i18n/routing';
import {
  ENRICH_BATCH,
  EXPAND_BATCH,
  addTmdbRef,
  clearMarkFor,
  dropTrailer,
  rateSeasonFor,
  enrichFor,
  expandFor,
  expandTitle,
  findOrAddByTitle,
  finishImport,
  markFor,
  recordViews,
  saveImportRows,
  startImport,
  stockFor,
  unrateFor
} from './catalog';
import { KINDS, GENRES } from './genres';
import { askCriticFor } from './critic';
import { IMPORT_BATCH, IMPORT_SOURCES } from './parse';
import { feedFor } from './views';
import { Views } from './wire';
import { afishaFor } from './views-afisha';
import { findLinesFor, rateStateFor, titleInfoFor } from './views-title';
import type { AfishaView, Card, FoundLine, RateState, TitleInfo } from './types';
import { CINEMAS, isCinemaId, refreshStale, showingOf, type CinemaId } from './afisha';
import { putEventExtra } from '@/lib/calendar/extras';

/**
 * Всё, что кино может менять. Каждое действие берёт человека из сессии:
 * экспорт этого файла — открытый POST, и браузер может прислать любой id.
 * Чужие метки не пишутся ничем — профиль по `?who=` только читается.
 *
 * Договор как у зала: `{ error: <ключ> }` или результат, фразы — в каталогах.
 */

async function me(): Promise<string | null> {
  const session = await readSession().catch(() => null);
  return session?.userId ?? null;
}

const LocaleIn = z.enum(routing.locales as unknown as [Locale, ...Locale[]]);
const Id = z.string().min(1).max(40);

const refresh = () => revalidatePath('/[locale]/(app)/cinema', 'layout');

// ─── Лента ──────────────────────────────────────────────────────────────────

/**
 * Что уже стоит на экране и сразу за ним. Только очередь, а не весь заход: до
 * 1.81 браузер слал сюда всё показанное, список упирался в потолок схемы, и
 * лента «кончалась» на сто десятой карточке. Показанное сервер знает сам — по
 * баллам, которые приходят тут же.
 */
const Ahead = z.array(Id).max(40).default([]);

const Act = z.object({
  id: Id,
  action: z.enum(['like', 'dislike', 'skip', 'want', 'watched', 'rate']),
  rating: z.number().int().min(1).max(10).optional(),
  /** Оценка одного сезона сериала; нет — весь тайтл. */
  season: z.number().int().min(1).max(99).optional(),
  locale: LocaleIn,
  /** Карточки, пролистанные до этой, — с баллами. */
  views: Views,
  ahead: Ahead
});

export type FeedResult = { error?: string; cards?: Card[] };

/** Следующая очередь. Показать нечего совсем — сходить за соседями сразу, а не после ответа. */
async function queueFor(userId: string, locale: Locale, ahead: string[]): Promise<Card[]> {
  const cards = await feedFor(userId, locale, { ahead });
  if (cards.length > 0) {
    after(() => stockFor(userId).catch((error) => console.warn('[podshar] cinema stock:', error)));
    return cards;
  }
  const added = await stockFor(userId).catch(() => 0);
  return added ? feedFor(userId, locale, { ahead }) : [];
}

/**
 * Действие в ленте и сразу следующая очередь, посчитанная уже с ним: вкус
 * сдвигается от каждого «зашло», и следующая карточка это знает.
 */
export async function feedAction(input: unknown): Promise<FeedResult> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Act.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { id, action, rating, season, locale, views, ahead } = parsed.data;
  if (action === 'rate' && !rating) return { error: 'invalid' };

  const exists = await prisma.cinemaTitle.count({ where: { id } });
  if (!exists) return { error: 'gone' };
  await recordViews(userId, views.filter((v) => v.id !== id));
  if (action === 'rate' && season) await rateSeasonFor(userId, id, season, rating as number);
  else await markFor(userId, id, action === 'rate' ? { kind: 'rate', rating: rating as number } : { kind: action }, 'feed');

  // Зашло — подтянуть соседей, чтобы лента не кончалась. После ответа:
  // TMDB думает дольше, чем человек листает.
  if (action === 'like' || action === 'want' || (action === 'rate' && (rating ?? 0) >= 8)) {
    after(() => expandTitle(id).catch((error) => console.warn('[podshar] cinema expand:', error)));
  }
  return { cards: await queueFor(userId, locale, ahead) };
}

const Next = z.object({ locale: LocaleIn, views: Views, ahead: Ahead });

/** Пролистанное — в баллы, взамен — очередь, посчитанная уже с ними. */
export async function feedNext(input: unknown): Promise<FeedResult> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Next.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { locale, views, ahead } = parsed.data;
  await recordViews(userId, views);
  return { cards: await queueFor(userId, locale, ahead) };
}

// ─── Профиль ────────────────────────────────────────────────────────────────

const Favourite = z.object({ slot: z.enum(['movie', 'series']), id: Id.nullable() });

/** Любимый фильм или сериал — только из своего оценённого. */
export async function setFavourite(input: unknown): Promise<{ error?: string; ok?: boolean }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Favourite.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { slot, id } = parsed.data;
  if (id) {
    const mark = await prisma.cinemaMark.findUnique({ where: { userId_titleId: { userId, titleId: id } }, select: { watched: true, rating: true } });
    if (!mark || (!mark.watched && mark.rating === null)) return { error: 'notWatched' };
  }
  const field = slot === 'movie' ? 'favoriteMovieId' : 'favoriteSeriesId';
  await prisma.cinemaProfile.upsert({
    where: { userId },
    create: { userId, [field]: id },
    update: { [field]: id }
  });
  refresh();
  return { ok: true };
}

const MarkIn = z.object({
  id: Id,
  action: z.enum(['rate', 'unwant', 'clear', 'want']),
  rating: z.number().int().min(1).max(10).optional()
});

/** Правка своей метки из профиля: переоценить, убрать из «хочу», снять оценку. */
export async function editMark(input: unknown): Promise<{ error?: string; ok?: boolean }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = MarkIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { id, action, rating } = parsed.data;
  if (action === 'clear') await clearMarkFor(userId, id);
  else if (action === 'rate') {
    if (!rating) return { error: 'invalid' };
    await markFor(userId, id, { kind: 'rate', rating }, 'manual');
  } else await markFor(userId, id, { kind: action }, 'manual');
  refresh();
  return { ok: true };
}

// ─── Импорт ─────────────────────────────────────────────────────────────────

/**
 * Строка импорта с проводов: браузер разобрал файл сам и шлёт пачками. Здесь
 * проверяется всё заново — разбор в браузере удобство, а не доверие.
 */
const Row = z.object({
  imdbId: z.string().regex(/^tt\d{5,10}$/).optional(),
  letterboxdUri: z.string().regex(/^https:\/\/boxd\.it\/[A-Za-z0-9]+$/).optional(),
  tmdb: z.string().regex(/^[mt]\d{1,9}$/).optional(),
  title: z.string().trim().min(1).max(300),
  originalTitle: z.string().trim().max(300).optional(),
  year: z.number().int().min(1870).max(2100).optional(),
  kind: z.enum(KINDS),
  rating: z.number().int().min(1).max(10).optional(),
  ratedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  watched: z.boolean(),
  want: z.boolean(),
  liked: z.boolean().optional(),
  genres: z.array(z.enum(GENRES)).max(10).optional(),
  directors: z.array(z.string().trim().min(1).max(120)).max(3).optional(),
  runtime: z.number().int().min(1).max(2000).optional(),
  imdbRating: z.number().min(0).max(10).optional(),
  imdbVotes: z.number().int().min(0).optional()
});

const Source = z.enum(IMPORT_SOURCES);
const Begin = z.object({ source: Source, rows: z.number().int().min(0).max(100_000) });

export async function importBegin(input: unknown): Promise<{ error?: string; id?: string }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Begin.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { id } = await startImport(userId, parsed.data.source, parsed.data.rows);
  return { id };
}

const Chunk = z.object({ source: Source, rows: z.array(Row).max(IMPORT_BATCH) });

export async function importChunk(input: unknown): Promise<{ error?: string; saved?: number }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Chunk.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const rows = parsed.data.source === 'imdb' ? parsed.data.rows.filter((r) => r.imdbId) : parsed.data.rows;
  const { saved } = await saveImportRows(userId, parsed.data.source, rows);
  return { saved };
}

const Finish = z.object({ id: Id, saved: z.number().int().min(0), skipped: z.number().int().min(0) });

export async function importFinish(input: unknown): Promise<{ error?: string; ok?: boolean }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Finish.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  await finishImport(userId, parsed.data.id, parsed.data.saved, parsed.data.skipped);
  refresh();
  return { ok: true };
}

/** Дотянуть из TMDB следующую пачку: постеры, описания, людей, соседей. */
export async function importEnrich(): Promise<{ error?: string; done?: number; left?: number }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  return enrichFor(userId, ENRICH_BATCH);
}

export async function importExpand(): Promise<{ error?: string; added?: number; left?: number }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const result = await expandFor(userId, EXPAND_BATCH);
  if (result.left === 0) refresh();
  return result;
}

const Broken = z.object({ id: Id, key: z.string().regex(/^[A-Za-z0-9_-]{11}$/) });

/** Плеер сказал, что ролик не играет: ключ вычёркивается для всех троих. */
export async function trailerBroken(input: unknown): Promise<{ error?: string; ok?: boolean }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Broken.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  await dropTrailer(parsed.data.id, parsed.data.key);
  return { ok: true };
}

// ─── Мопс-критик ────────────────────────────────────────────────────────────

const CriticIn = z.object({ locale: LocaleIn });

/** Разбор вкуса мопсом-критиком — только по кнопке, потолок в `critic.ts`. */
export async function askCinemaCritic(input: unknown): Promise<{ error?: string; ok?: boolean }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = CriticIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const result = await askCriticFor(userId, parsed.data.locale);
  if (result.error) return { error: result.error };
  refresh();
  return { ok: true };
}

const WantTitle = z.object({ title: z.string().trim().min(1).max(150), year: z.number().int().min(1870).max(2100).nullable() });

/** «Хочу глянуть» на то, что критик посоветовал вне каталога: найти в TMDB и завести. */
export async function wantByTitle(input: unknown): Promise<{ error?: string; ok?: boolean }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = WantTitle.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const id = await findOrAddByTitle(parsed.data.title, parsed.data.year, false);
  if (!id) return { error: 'notFound' };
  await markFor(userId, id, { kind: 'want' }, 'manual');
  refresh();
  return { ok: true };
}

// ─── Окно оценки и «найти и оценить» ────────────────────────────────────────

const StateIn = z.object({ id: Id, locale: LocaleIn });

/** Что у человека уже стоит у тайтла — окно оценки спрашивает это само, по id. */
export async function rateState(input: unknown): Promise<{ error?: string; state?: RateState }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = StateIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const state = await rateStateFor(userId, parsed.data.id, parsed.data.locale);
  return state ? { state } : { error: 'gone' };
}

const RateIn = z.object({
  id: Id,
  locale: LocaleIn,
  /** rate — оценка (весь тайтл или сезон), watched — смотрел без оценки, clear — снять всё. */
  action: z.enum(['rate', 'watched', 'clear']),
  rating: z.number().int().min(1).max(10).optional(),
  season: z.number().int().min(1).max(99).optional()
});

/**
 * Оценка из окна — из профиля, поиска, советов критика. Переоценка — та же
 * оценка поверх; «смотрел без оценки» снимает оценку, но не просмотр.
 * Оценил то, что было в «хочу», — уходит оттуда (`markFor` 'rate').
 */
export async function rateTitle(input: unknown): Promise<{ error?: string; state?: RateState }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = RateIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { id, locale, action, rating, season } = parsed.data;
  if (action === 'rate' && !rating) return { error: 'invalid' };
  const exists = await prisma.cinemaTitle.count({ where: { id } });
  if (!exists) return { error: 'gone' };

  if (action === 'clear') await clearMarkFor(userId, id);
  else if (action === 'watched') await unrateFor(userId, id);
  else if (season) await rateSeasonFor(userId, id, season, rating as number, 'manual');
  else await markFor(userId, id, { kind: 'rate', rating: rating as number }, 'manual');

  // Высокая оценка — подтянуть соседей, как «зашло» в ленте. После ответа.
  if (action === 'rate' && (rating ?? 0) >= 8) {
    after(() => expandTitle(id).catch((error) => console.warn('[podshar] cinema expand:', error)));
  }
  refresh();
  const state = await rateStateFor(userId, id, locale);
  return state ? { state } : { error: 'gone' };
}

const FindIn = z.object({ query: z.string().trim().min(2).max(120), locale: LocaleIn, tmdb: z.boolean().default(false) });

/**
 * «Найти и оценить»: каталог — на каждый ввод (с задержкой, это своя база),
 * TMDB — только по Enter или кнопке (`tmdb: true`).
 */
export async function findTitles(input: unknown): Promise<{ error?: string; local?: FoundLine[]; remote?: FoundLine[] }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = FindIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  return findLinesFor(userId, parsed.data.query, parsed.data.locale, parsed.data.tmdb);
}

const RefIn = z.object({ tmdb: z.string().regex(/^[mt]\d{1,9}$/) });

/** Строка из TMDB, по которой нажали «оценить» или «хочу», — завести в каталог и отдать id. */
export async function addFound(input: unknown): Promise<{ error?: string; id?: string }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = RefIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const key = parsed.data.tmdb;
  const id = await addTmdbRef({ kind: key[0] === 'm' ? 'movie' : 'tv', id: Number(key.slice(1)) }).catch((error) => {
    console.warn('[podshar] cinema add:', error);
    return null;
  });
  return id ? { id } : { error: 'notFound' };
}

const TitleIn = z.object({ title: z.string().trim().min(1).max(150), year: z.number().int().min(1870).max(2100).nullable() });

/** Совет критика вне каталога, который хотят оценить: найти в TMDB, завести и отдать id. */
export async function addByTitle(input: unknown): Promise<{ error?: string; id?: string }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = TitleIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const id = await findOrAddByTitle(parsed.data.title, parsed.data.year, false);
  return id ? { id } : { error: 'notFound' };
}

// ─── Афиша ──────────────────────────────────────────────────────────────────

const AfishaIn = z.object({ locale: LocaleIn });

/**
 * Афиша для вкладки — после отрисовки, из снимков в базе. Устарел снимок —
 * переснимается после ответа (`after()`): к следующему запросу уже свежий.
 */
export async function afishaNow(input: unknown): Promise<{ error?: string; view?: AfishaView }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = AfishaIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const view = await afishaFor(userId, parsed.data.locale);
  if (view.stale) after(() => refreshStale().catch((error) => console.warn('[podshar] afisha refresh:', error)));
  return { view };
}

const ShowIn = z.object({ cinema: z.string().refine(isCinemaId), film: z.string().min(3).max(60), at: z.string().datetime() });

/**
 * Сеанс из афиши — в общий календарь: название, кинотеатр и зал, язык,
 * ссылка на билеты, значок кино и остановка кинотеатра — сразу видно, когда
 * выезжать. Пишется только то, что правда есть в снимке афиши; тот же сеанс
 * второй раз не ложится.
 */
export async function afishaToCalendar(input: unknown): Promise<{ error?: string; ok?: boolean; already?: boolean; day?: string }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = ShowIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { cinema, film, at } = parsed.data;
  const found = await showingOf(cinema as CinemaId, film, at);
  if (!found) return { error: 'gone' };
  const { film: f, show } = found;
  const src = CINEMAS[cinema as CinemaId];
  const startsAt = new Date(show.at);
  const endsAt = show.until ? new Date(show.until) : new Date(startsAt.getTime() + ((f.minutes ?? 110) + 20) * 60_000);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(startsAt);

  const same = await prisma.calendarEvent.findFirst({ where: { title: f.title, startsAt }, select: { id: true } });
  if (same) return { ok: true, already: true, day };
  const created = await prisma.calendarEvent.create({
    data: {
      title: f.title,
      // У blue зал и так зовётся по кинотеатру («Abaton 4»): «blue Cinema, Abaton 4».
      location: (src.kind === 'blue' ? `blue Cinema, ${show.screen}` : `${src.name}, ${show.screen}`).slice(0, 120),
      description: [[show.lang, show.extra].filter(Boolean).join(' · '), show.url].join('\n').slice(0, 1000),
      startsAt,
      endsAt,
      allDay: false,
      createdById: userId
    },
    select: { id: true }
  });
  await putEventExtra(created.id, { station: src.stop, icon: 'cinema' }, startsAt);
  revalidatePath('/calendar');
  return { ok: true, day };
}

// ─── Окно фильма ────────────────────────────────────────────────────────────

const InfoIn = z.object({ id: Id.optional(), tmdb: z.string().regex(/^[mt]\d{1,9}$/).optional(), locale: LocaleIn }).refine((v) => v.id || v.tmdb);

/** Всё про тайтл — для окна фильма. Нет в каталоге — TMDB по нажатию, без записи. */
export async function titleInfo(input: unknown): Promise<{ error?: string; info?: TitleInfo }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = InfoIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const info = await titleInfoFor(userId, parsed.data, parsed.data.locale);
  return info ? { info } : { error: 'gone' };
}

// ─── Настройки ──────────────────────────────────────────────────────────────

const LangIn = z.object({ lang: z.enum(['site', 'en']) });

/** «Названия по-английски» — своя настройка, `countdowns` (`cinema-titles:<id>`). */
export async function setTitleLang(input: unknown): Promise<{ error?: string; ok?: boolean }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = LangIn.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const key = `cinema-titles:${userId}`;
  if (parsed.data.lang === 'site') await prisma.countdown.deleteMany({ where: { key } });
  else await prisma.countdown.upsert({ where: { key }, create: { key, label: 'en', targetAt: new Date() }, update: { label: 'en' } });
  refresh();
  return { ok: true };
}
