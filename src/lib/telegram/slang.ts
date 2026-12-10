import 'server-only';

import { prisma } from '@/lib/db';
import { weekOf, type Slang } from './words';

/**
 * Новые слова из чата, как их сохранил бот (`bot.ts` → `digest`). Отдельным
 * файлом, без бота: его читает бриф мопса, а бот сам читает бриф — словарь,
 * который мопс и так знает.
 */

export type SlangState = { done: string | null; list: Slang[] };

export const json = <T>(text: string | undefined | null, fallback: T): T => {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
};

export async function slangState(): Promise<SlangState> {
  const row = await prisma.countdown.findUnique({ where: { key: 'tg-slang' } });
  return json<SlangState>(row?.label, { done: null, list: [] });
}

/**
 * Свежий сленг для брифа мопса: слова последних четырёх недель. Меняется раз
 * в неделю, поэтому живёт в кешируемой части брифа — кеш переписывается раз в
 * неделю, а не на каждый вопрос. Не прочиталось — пусто, мопс без него жил.
 */
export async function freshSlang(): Promise<string[]> {
  try {
    const { list } = await slangState();
    const from = weekOf(new Date(Date.now() - 28 * 86_400_000));
    return list.filter((s) => s.week >= from).map((s) => s.w);
  } catch {
    return [];
  }
}
