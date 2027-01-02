import 'server-only';

import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/db';
import { isLight, isTheme, type Light, type PultTheme } from './catalog';
import { lifted, lookKey, rawLook, shopPhase, themeKey, toggleKey } from './data';
import { GOAL_KG } from './catalog';

/**
 * Записи магазина. Человека сюда передают действия (`actions.ts`), а они берут
 * его только из сессии: каждый экспорт `'use server'`-файла — открытый POST,
 * поэтому функции с `userId` живут здесь.
 */

export type ShopError = 'signedOut' | 'closed' | 'short' | 'taken' | 'bad';
export type ShopResult = { ok: true } | { error: ShopError };

const taken = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

async function wearFor(userId: string, next: Partial<{ theme: PultTheme; light: Light }>) {
  const label = Object.values({ ...(await rawLook(userId)), ...next }).join(':');
  const key = lookKey(userId);
  await prisma.countdown.upsert({ where: { key }, create: { key, label, targetAt: new Date() }, update: { label } });
}

/** Отдать шар за тему. Одна на человека: вторую не даст уникальный ключ. */
export async function takeThemeFor(userId: string, theme: unknown): Promise<ShopResult> {
  if (!isTheme(theme)) return { error: 'bad' };
  if (shopPhase() !== 'open') return { error: 'closed' };
  // Тонны считает сервер в момент покупки, а не страница, открытая утром.
  if ((await lifted()).total < GOAL_KG) return { error: 'short' };
  try {
    await prisma.countdown.create({ data: { key: themeKey(userId), label: theme, targetAt: new Date() } });
  } catch (e) {
    if (taken(e)) return { error: 'taken' };
    throw e;
  }
  await wearFor(userId, { theme });
  return { ok: true };
}

/** Переключатель дня и ночи — бесплатно, пока магазин открыт. Второй раз — то же самое. */
export async function takeToggleFor(userId: string): Promise<ShopResult> {
  if (shopPhase() !== 'open') return { error: 'closed' };
  const key = toggleKey(userId);
  await prisma.countdown.upsert({ where: { key }, create: { key, label: 'free', targetAt: new Date() }, update: {} });
  return { ok: true };
}

/** Надеть свою тему или вернуть лёд. */
export async function wearThemeFor(userId: string, theme: unknown): Promise<ShopResult> {
  if (theme !== 'ice' && !isTheme(theme)) return { error: 'bad' };
  if (theme !== 'ice') {
    const own = await prisma.countdown.findUnique({ where: { key: themeKey(userId) }, select: { label: true } });
    if (own?.label !== theme) return { error: 'bad' };
  }
  await wearFor(userId, { theme });
  return { ok: true };
}

export async function setLightFor(userId: string, light: unknown): Promise<ShopResult> {
  if (!isLight(light)) return { error: 'bad' };
  await wearFor(userId, { light });
  return { ok: true };
}
