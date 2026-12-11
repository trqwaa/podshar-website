import 'server-only';

import { prisma } from '@/lib/db';
import { authConfigured } from '@/lib/auth/config';
import type { Station } from '@/lib/types';
import { eventExtra, eventExtras } from '@/lib/calendar/extras';
import type { EventIconKey } from '@/lib/calendar/icons';

/**
 * Событие календаря глазами поездов: когда, куда и к какой станции.
 *
 * Читает ту же таблицу, что календарь, но одно событие или короткий список
 * ближайших, а не сетку по дням. Час — `startsAt` как есть: календарь
 * записывает его через `zurichAt`, и пересчитывать его здесь незачем.
 */

export type TripEvent = {
  id: string;
  title: string;
  location: string | null;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  station: Station | null;
  icon: EventIconKey | null;
};

const SELECT = { id: true, title: true, location: true, startsAt: true, endsAt: true, allDay: true } as const;

export async function tripEvent(id: string): Promise<TripEvent | null> {
  if (!authConfigured() || !/^[\w-]{1,40}$/.test(id)) return null;
  const row = await prisma.calendarEvent.findUnique({ where: { id }, select: SELECT });
  if (!row) return null;
  return { ...row, ...(await eventExtra(row.id)) };
}

/** Сколько дней вперёд мопс ищет событие по названию. */
const AHEAD_DAYS = 14;
/** Уже идущее событие тоже годится: «кто первый» тогда считается от «сейчас». */
const RUNNING_MS = 3 * 60 * 60_000;

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ё/g, 'е');

/**
 * Ближайшие события со станцией и часом — для мопса.
 *
 * Без станции событие ему бесполезно: ехать некуда, угадывать он не должен.
 * `words` — слова из названия, как их сказал человек; пусто — просто ближайшие.
 */
export async function upcomingTrips(words: string, now = Date.now()): Promise<TripEvent[]> {
  if (!authConfigured()) return [];

  const rows = await prisma.calendarEvent.findMany({
    where: {
      allDay: false,
      startsAt: { gte: new Date(now - RUNNING_MS), lte: new Date(now + AHEAD_DAYS * 86_400_000) }
    },
    orderBy: { startsAt: 'asc' },
    take: 60,
    select: SELECT
  });

  const extras = await eventExtras(rows.map((row) => row.id));
  const wanted = fold(words).split(/\s+/).filter((w) => w.length >= 2);

  return rows
    .filter((row) => extras[row.id]?.station)
    .filter((row) => {
      // Ещё идёт или ещё не началось: закончившееся вчера вечером не годится.
      const end = row.endsAt ?? new Date(row.startsAt.getTime() + RUNNING_MS);
      return end.getTime() > now;
    })
    .filter((row) => wanted.every((w) => fold(`${row.title} ${row.location ?? ''}`).includes(w)))
    .map((row) => ({ ...row, ...extras[row.id] }));
}
