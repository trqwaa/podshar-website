import 'server-only';

import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import { isEventIcon, type EventIconKey } from '@/lib/calendar/icons';
import { stationById } from '@/lib/sbb';
import type { Station } from '@/lib/types';

/**
 * То, чего у события нет в схеме: станция, к которой ехать, и значок.
 *
 * **Станция.** У события есть «где», но это свободный текст: «Kino Abaton»,
 * «у Бориса». Его нельзя отдать SBB, а угадать по нему станцию значит нарушить
 * правило «станция выбирается из списка, а не угадывается» — поле, бравшее
 * первое совпадение, уже однажды месяцами показывало чужие поезда. Поэтому у
 * события своё необязательное поле «станция» с тем же выбором из списка, что
 * на поездах. Имя сервер берёт у SBB сам, что бы ни прислал браузер.
 *
 * **Значок.** Один из закрытого набора (`calendar/icons.ts`), рисуется слева
 * от события.
 *
 * Колонок под это у `calendar_events` нет, а база одна на троих — схема
 * меняется только сговорившись. Поэтому обе вещи лежат одной строкой в
 * `countdowns`, как кладовка и подписки: ключ `event-extra:<id события>`, в
 * `label` — JSON `{ station?, icon? }`, в `targetAt` — начало события (по нему
 * видно, что строка старая). Строка уходит вместе с событием (`deleteEvent`);
 * пустая — не хранится вовсе. Событие, снесённое каскадом вместе с автором,
 * оставит сироту — её никто не прочтёт: читают только по id живых событий.
 */

const PREFIX = 'event-extra:';
export const eventExtraKey = (eventId: string) => `${PREFIX}${eventId}`;

export type EventExtra = { station: Station | null; icon: EventIconKey | null };
const EMPTY: EventExtra = { station: null, icon: null };

function parse(label: string): EventExtra {
  try {
    const value = JSON.parse(label) as { station?: { id?: unknown; name?: unknown }; icon?: unknown };
    const s = value?.station;
    const station =
      s && typeof s.id === 'string' && /^\d+$/.test(s.id) && typeof s.name === 'string' && s.name
        ? { id: s.id, name: s.name }
        : null;
    return { station, icon: isEventIcon(value?.icon) ? value.icon : null };
  } catch {
    // Чужая или битая строка — значит ничего нет.
    return EMPTY;
  }
}

/** Дополнения нескольких событий одним запросом: `{ id события: { station, icon } }`. */
export async function eventExtras(eventIds: string[]): Promise<Record<string, EventExtra>> {
  if (!authConfigured() || eventIds.length === 0) return {};
  const rows = await prisma.countdown.findMany({
    where: { key: { in: eventIds.map(eventExtraKey) } },
    select: { key: true, label: true }
  });
  const out: Record<string, EventExtra> = {};
  for (const row of rows) out[row.key.slice(PREFIX.length)] = parse(row.label);
  return out;
}

export async function eventExtra(eventId: string): Promise<EventExtra> {
  return (await eventExtras([eventId]))[eventId] ?? EMPTY;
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

/** Записать дополнения события; пустые — убрать строку. */
export async function putEventExtra(eventId: string, extra: EventExtra, startsAt: Date) {
  const key = eventExtraKey(eventId);
  if (!extra.station && !extra.icon) {
    await prisma.countdown.deleteMany({ where: { key } });
    return;
  }
  const label = JSON.stringify({
    ...(extra.station ? { station: { id: extra.station.id, name: extra.station.name } } : {}),
    ...(extra.icon ? { icon: extra.icon } : {})
  });
  await prisma.countdown.upsert({
    where: { key },
    update: { label, targetAt: startsAt },
    create: { key, label, targetAt: startsAt }
  });
}
