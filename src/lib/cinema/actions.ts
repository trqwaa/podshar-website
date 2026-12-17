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
  clearMarkFor,
  dropTrailer,
  rateSeasonFor,
  enrichFor,
  expandFor,
  expandTitle,
  findOrAddByTitle,
  finishImport,
  markFor,
  saveImportRows,
  startImport
} from './catalog';
import { KINDS, GENRES } from './genres';
import { askCriticFor } from './critic';
import { IMPORT_BATCH } from './parse';
import { FEED_SIZE, feedFor } from './views';
import type { Card } from './types';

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
const Shown = z.array(Id).max(200).default([]);

const refresh = () => revalidatePath('/[locale]/(app)/cinema', 'layout');

// ─── Лента ──────────────────────────────────────────────────────────────────

const Act = z.object({
  id: Id,
  action: z.enum(['like', 'dislike', 'skip', 'shown', 'want', 'watched', 'rate']),
  rating: z.number().int().min(1).max(10).optional(),
  /** Оценка одного сезона сериала; нет — весь тайтл. */
  season: z.number().int().min(1).max(99).optional(),
  locale: LocaleIn,
  /** Что уже было на экране в этот заход — не повторять. */
  shown: Shown,
  /** Нужна ли новая очередь: на «показано» при прокрутке — только когда она кончается. */
  more: z.boolean().default(true)
});

export type FeedResult = { error?: string; cards?: Card[] };

/**
 * Действие в ленте и сразу следующая очередь, посчитанная уже с ним: вкус
 * сдвигается от каждого «зашло», и следующая карточка это знает.
 */
export async function feedAction(input: unknown): Promise<FeedResult> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Act.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { id, action, rating, season, locale, shown, more } = parsed.data;
  if (action === 'rate' && !rating) return { error: 'invalid' };

  const exists = await prisma.cinemaTitle.count({ where: { id } });
  if (!exists) return { error: 'gone' };
  if (action === 'rate' && season) await rateSeasonFor(userId, id, season, rating as number);
  else await markFor(userId, id, action === 'rate' ? { kind: 'rate', rating: rating as number } : { kind: action }, 'feed');

  // Зашло — подтянуть соседей, чтобы лента не кончалась. После ответа:
  // TMDB думает дольше, чем человек листает.
  if (action === 'like' || action === 'want' || (action === 'rate' && (rating ?? 0) >= 8)) {
    after(() => expandTitle(id).catch((error) => console.warn('[podshar] cinema expand:', error)));
  }
  if (!more) return {};
  return { cards: await feedFor(userId, locale, { shown: [...shown, id] }) };
}

const More = z.object({ locale: LocaleIn, shown: Shown });

export async function feedMore(input: unknown): Promise<FeedResult> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = More.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  return { cards: await feedFor(userId, parsed.data.locale, { shown: parsed.data.shown, count: FEED_SIZE }) };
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

const Begin = z.object({ source: z.enum(['imdb', 'letterboxd']), rows: z.number().int().min(0).max(100_000) });

export async function importBegin(input: unknown): Promise<{ error?: string; id?: string }> {
  const userId = await me();
  if (!userId) return { error: 'signedOut' };
  const parsed = Begin.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { id } = await startImport(userId, parsed.data.source, parsed.data.rows);
  return { id };
}

const Chunk = z.object({ source: z.enum(['imdb', 'letterboxd']), rows: z.array(Row).max(IMPORT_BATCH) });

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
