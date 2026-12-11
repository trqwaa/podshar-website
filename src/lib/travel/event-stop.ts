import 'server-only';

import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import { stationById } from '@/lib/sbb';
import type { Station } from '@/lib/types';

/**
 * К какой станции ехать на событие — без миграции.
 *
 * У события есть «где», но это свободный текст: «Kino Abaton», «у Бориса».
 * Его нельзя отдать SBB, а угадать по нему станцию значит нарушить правило
 * «станция выбирается из списка, а не угадывается» — поле, бравшее первое
 * совпадение, уже однажды месяцами показывало чужие поезда. Поэтому у события
 * своё необязательное поле «станция» с тем же выбором из списка, что на
 * поездах.
 *
 * Колонки под номер у `calendar_events` нет, а база одна на троих — схема
 * меняется только сговорившись. Станция лежит в `countdowns`, как кладовка и
 * подписки: ключ `event-stop:<id события>`, в `label` — номер и имя JSON-ом,
 * в `targetAt` — начало события (по нему видно, что строка старая). Имя
 * сервер берёт у SBB сам, что бы ни прислал браузер.
 *
 * Строка уходит вместе с событием (`deleteEvent`). Событие, снесённое вместе
 * с автором (каскад по `createdById`), оставит строку-сироту — её никто не
 * прочтёт, потому что читают только по id живых событий.
 */

const PREFIX = 'event-stop:';
export const eventStopKey = (eventId: string) => `${PREFIX}${eventId}`;

function parse(label: string): Station | null {
  try {
    const value = JSON.parse(label) as { id?: unknown; name?: unknown };
    if (typeof value?.id === 'string' && /^\d+$/.test(value.id) && typeof value.name === 'string' && value.name) {
      return { id: value.id, name: value.name };
    }
  } catch {
    // Чужая или битая строка — значит станции нет.
  }
  return null;
}

/** Станции нескольких событий одним запросом: `{ id события: станция }`. */
export async function eventStops(eventIds: string[]): Promise<Record<string, Station>> {
  if (!authConfigured() || eventIds.length === 0) return {};
  const rows = await prisma.countdown.findMany({
    where: { key: { in: eventIds.map(eventStopKey) } },
    select: { key: true, label: true }
  });
  const out: Record<string, Station> = {};
  for (const row of rows) {
    const station = parse(row.label);
    if (station) out[row.key.slice(PREFIX.length)] = station;
  }
  return out;
}

export async function eventStop(eventId: string): Promise<Station | null> {
  return (await eventStops([eventId]))[eventId] ?? null;
}

/**
 * Проверить номер у SBB. `undefined` — SBB не ответили, `null` — такой нет.
 * Отдельно от записи: событие и станция пишутся одним махом, и проверять
 * надо до того, как в базу легло хоть что-то.
 */
export async function checkStop(stop: string): Promise<Station | null | undefined> {
  try {
    const found = await stationById(stop);
    return found ? { id: found.id, name: found.name } : null;
  } catch (error) {
    console.warn('[podshar] SBB не ответили про станцию события:', error instanceof Error ? error.message : error);
    return undefined;
  }
}

/** Записать станцию события или убрать её (`null`). */
export async function putEventStop(eventId: string, station: Station | null, startsAt: Date) {
  const key = eventStopKey(eventId);
  if (!station) {
    await prisma.countdown.deleteMany({ where: { key } });
    return;
  }
  const label = JSON.stringify({ id: station.id, name: station.name });
  await prisma.countdown.upsert({
    where: { key },
    update: { label, targetAt: startsAt },
    create: { key, label, targetAt: startsAt }
  });
}
