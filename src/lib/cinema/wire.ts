import { z } from 'zod';

/**
 * Показы ленты на проводах: их шлют и действия (`feedNext`, `feedAction`), и
 * прощальный запрос уходящей страницы (`/api/cinema/seen`). Схема одна на всех;
 * отдельным файлом, потому что из `'use server'`-файла вынести можно только
 * действия. Больше шестидесяти за раз не копится: лента шлёт их каждые
 * несколько карточек.
 */
export const Views = z
  .array(z.object({ id: z.string().min(1).max(40), points: z.number().int().min(-2).max(2) }))
  .max(60)
  .default([]);
export type View = { id: string; points: number };
