import 'server-only';

import { getTranslations } from 'next-intl/server';

import type { Locale } from '@/i18n/routing';
import { authConfigured } from '@/lib/auth/config';
import { hasBirthday } from '@/lib/birthdays';
import { rangeEvents, zurichMidnight, type CalendarEvent } from '@/lib/calendar/events';
import { ZONE, dayKey, shiftDay } from '@/lib/calendar/scales';
import { prisma } from '@/lib/db';
import { PATCHES } from '@/lib/patches';
import { GOAL_KG } from '@/lib/shop/catalog';
import { shopPulse } from '@/lib/shop/data';

/**
 * Новости сайта на главной: что скоро в календаре и что нового у остальных.
 *
 * Сделано по образцу рабочего портала владельца: «дальше в календаре»
 * отдельной карточкой и под ней лента, как входящие, — только одной плиткой,
 * которая листается. Плитка — `NewsTile` и `NewsPanel`.
 *
 * Всё считается здесь, на сервере, и уезжает в браузер готовыми строками: и
 * «вчера, 16:07», и «в календарь: «ужин» · пт 23.10». Строка, посчитанная на
 * сервере и отданная пропом, при гидратации совпадает сама с собой, а «вчера»,
 * посчитанное в браузере, около полуночи разошлось бы с серверным.
 *
 * **Новое приложение сайта — новый источник.** Источник — функция, которая
 * отдаёт свои записи ленты; добавить её в `SOURCES`, и лента возьмёт её
 * записи, отсортирует по времени вместе с остальными и пометит непрочитанное.
 * Так сюда приедет, например, учёт питания.
 */

/**
 * Сколько назад смотрит лента. Два дня — решение владельца от 2 ноября 2026:
 * лента чистится сама, старое уходит, и она не превращается в архив.
 */
const FEED_DAYS = 2;
/** На сколько вперёд смотрит календарь. Неделя — горизонт «скоро». */
const AHEAD_DAYS = 7;
/** Записей в ленте окна. Больше двадцати за две недели — это уже архив. */
const FEED_LIMIT = 20;

export type NewsPerson = { name: string; avatarPreset: string | null };

export type NewsEntry = {
  id: string;
  /** Когда случилось, мс. По нему сортировка и «непрочитано». */
  at: number;
  who: NewsPerson | null;
  /** Своё действие не бывает «новым» для себя. */
  mine: boolean;
  /** Номер патча по порядку — только у патчей: прочитанное у них считается по нему. */
  seq?: number;
  text: string;
  /** «вчера, 16:07» — посчитано на сервере. */
  when: string;
  href: string;
};

export type NewsNext = { title: string; when: string; where: string | null; href: string };

export type NewsDay = { label: string; items: { id: string; time: string; title: string; href: string }[] };

export type News = {
  next: NewsNext | null;
  days: NewsDay[];
  feed: NewsEntry[];
  /** Когда сервер собрал ленту, мс: всё, что было до него, зритель видел. */
  now: number;
  /**
   * День рождения не вписан — над лентой напоминание. Тёмной карточкой, первой
   * в плитке: владелец просил, чтобы это было заметно (26 октября 2026).
   */
  askBirthday: boolean;
  /** Магазин открыт — карточка ивента первой (решение владельца, 2 января 2027). */
  event: { title: string; line: string; level: number } | null;
};

type Translate = (key: string, values?: Record<string, string | number>) => string;

type Context = {
  userId: string;
  locale: Locale;
  now: Date;
  since: Date;
  t: Translate;
  /** «сегодня, 16:07» / «вчера» / «пн 19.10» для момента в прошлом или будущем. */
  dayAt: (at: Date, withTime: boolean) => string;
};

type Source = (ctx: Context) => Promise<NewsEntry[]>;

const person = (user: { displayName: string; avatarPreset: string | null }): NewsPerson => ({
  name: user.displayName.split(' ')[0],
  avatarPreset: user.avatarPreset
});

const calendarHref = (key: string) => `/calendar?v=day&d=${key}`;

/**
 * Кто что завёл в календарь. Только другие: лента — это «что нового у
 * остальных», а своё событие новостью для себя не бывает.
 */
const eventsAdded: Source = async ({ userId, since, t, dayAt }) => {
  const rows = await prisma.calendarEvent.findMany({
    where: { createdAt: { gte: since }, createdById: { not: userId } },
    orderBy: { createdAt: 'desc' },
    take: FEED_LIMIT,
    include: { createdBy: { select: { id: true, displayName: true, avatarPreset: true } } }
  });
  return rows.map((row) => ({
    id: `event:${row.id}`,
    at: row.createdAt.getTime(),
    who: person(row.createdBy),
    mine: false,
    text: t('event', { title: row.title, when: dayAt(row.startsAt, !row.allDay) }),
    when: dayAt(row.createdAt, true),
    href: calendarHref(dayKey(row.startsAt))
  }));
};

/** Что другие прикрепили на общую доску. Личный список — не новости, его видит один. */
const notesPinned: Source = async ({ userId, since, t, dayAt }) => {
  const rows = await prisma.todoItem.findMany({
    where: { shared: true, createdAt: { gte: since }, createdById: { not: userId } },
    orderBy: { createdAt: 'desc' },
    take: FEED_LIMIT,
    include: { createdBy: { select: { id: true, displayName: true, avatarPreset: true } } }
  });
  return rows.map((row) => ({
    id: `note:${row.id}`,
    at: row.createdAt.getTime(),
    who: person(row.createdBy),
    mine: false,
    text: t('note', { title: row.title }),
    when: dayAt(row.createdAt, true),
    href: '/todos'
  }));
};

/**
 * Вышедшие патчи — новости сайта, поэтому все, и свои тоже; свой только не
 * помечается новым.
 *
 * Дата у патча без времени, поэтому в ленте он стоит в полдень своего дня по
 * Цюриху, а пока полдень не наступил — «сейчас». Прочитанное у патчей считается
 * по номеру (`seq`), а не по времени: полдень не годится — патч, выкаченный в
 * 16:07, не стал бы новым для заглянувшего в час дня; время сборки тоже —
 * каждая следующая выкатка в тот же день сдвигала его, и прочитанный патч
 * снова загорался.
 */
const patchesReleased: Source = async ({ userId, now, since, t, dayAt }) => {
  const fresh = PATCHES.filter((p) => zurichMidnight(p.date).getTime() >= since.getTime() - 86_400_000);
  if (fresh.length === 0) return [];
  const authors = await prisma.user.findMany({
    where: { handle: { in: [...new Set(fresh.map((p) => p.author))] } },
    select: { id: true, handle: true, displayName: true, avatarPreset: true }
  });
  const byHandle = new Map(authors.map((a) => [a.handle, a]));
  return fresh.map((p) => {
    const at = new Date(Math.min(zurichMidnight(p.date).getTime() + 12 * 3600_000, now.getTime()));
    const author = byHandle.get(p.author);
    // В ленту — первая фраза: она и есть заголовок, целиком текст на странице
    // патчей. Длинная первая фраза режется по слову, а не посреди него.
    const [lead] = p.note.split('. ');
    const note =
      p.note.length <= 90 ? p.note : lead.length <= 90 ? lead : `${p.note.slice(0, 90).replace(/\s+\S*$/, '')}…`;
    return {
      id: `patch:${p.version}`,
      at: at.getTime(),
      who: author ? person(author) : null,
      mine: author?.id === userId,
      seq: PATCHES.length - PATCHES.indexOf(p),
      text: t('patch', { version: p.version, note }),
      when: dayAt(at, false),
      href: '/patches'
    };
  });
};

/**
 * Кто из остальных двоих качался (1.53): законченные тренировки, с названием
 * и числом сделанных подходов. Своя тренировка новостью для себя не бывает.
 * Ссылка — в историю его дневника.
 */
const workoutsDone: Source = async ({ userId, since, t, dayAt }) => {
  const rows = await prisma.gymSession.findMany({
    where: { completedAt: { gte: since }, userId: { not: userId } },
    orderBy: { completedAt: 'desc' },
    take: FEED_LIMIT,
    include: {
      user: { select: { id: true, handle: true, displayName: true, avatarPreset: true } },
      _count: { select: { sets: { where: { done: true } } } }
    }
  });
  return rows.map((row) => ({
    id: `workout:${row.id}`,
    at: (row.completedAt ?? row.scheduledFor).getTime(),
    who: person(row.user),
    mine: false,
    text: row.focus ? t('workout', { title: row.focus, sets: row._count.sets }) : t('workoutPlain', { sets: row._count.sets }),
    when: dayAt(row.completedAt ?? row.scheduledFor, true),
    href: `/gym/training?tab=history&who=${encodeURIComponent(row.user.handle)}`
  }));
};

/**
 * Кто закинул фото (1.90). Пачка — одна строка: сорок фото с дня рождения не
 * должны вытеснить из ленты всё остальное. Пачка — это фото одного человека,
 * между которыми меньше часа. Ссылка — на последнее из них.
 */
const photosAdded: Source = async ({ userId, since, t, dayAt }) => {
  const rows = await prisma.galleryPhoto.findMany({
    where: { createdAt: { gte: since }, uploaderId: { not: userId } },
    orderBy: { createdAt: 'desc' },
    take: 500,
    select: { id: true, createdAt: true, uploaderId: true, uploader: { select: { displayName: true, avatarPreset: true } } }
  });
  const packs: { first: (typeof rows)[number]; last: number; n: number }[] = [];
  for (const row of rows) {
    const at = row.createdAt.getTime();
    const pack = packs.find((p) => p.first.uploaderId === row.uploaderId && p.last - at < 3600_000);
    if (pack) {
      pack.n++;
      pack.last = at;
    } else packs.push({ first: row, last: at, n: 1 });
  }
  return packs.slice(0, FEED_LIMIT).map(({ first, n }) => ({
    id: `photo:${first.id}`,
    at: first.createdAt.getTime(),
    who: person(first.uploader),
    mine: false,
    text: t('photos', { n }),
    when: dayAt(first.createdAt, true),
    href: `/gallery?photo=${first.id}`
  }));
};

/** Источники ленты. Новое приложение — новая функция выше и строчка здесь. */
const SOURCES: Source[] = [eventsAdded, notesPinned, patchesReleased, workoutsDone, photosAdded];

export async function newsFor({ userId, locale }: { userId: string; locale: Locale }): Promise<News> {
  const t: Translate = await getTranslations({ locale, namespace: 'news' });
  const now = new Date();
  const todayKey = dayKey(now);

  const clock = new Intl.DateTimeFormat(locale, { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const short = new Intl.DateTimeFormat(locale, { timeZone: ZONE, weekday: 'short', day: '2-digit', month: '2-digit' });
  const long = new Intl.DateTimeFormat(locale, { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long' });

  /**
   * «сегодня» / «завтра» / «вчера» по цюрихским суткам, иначе «пн 19.10».
   * Строчными: `Intl` пишет английские и немецкие дни с заглавной, а названия
   * на сайте — строчные. И без запятой после дня недели: «сб 24.10, 00:00», а
   * не «сб, 24.10, 00:00».
   */
  const dayWord = (key: string, fmt: Intl.DateTimeFormat, at: Date) =>
    key === todayKey
      ? t('today')
      : key === shiftDay(todayKey, 1)
        ? t('tomorrow')
        : key === shiftDay(todayKey, -1)
          ? t('yesterday')
          : fmt.format(at).replace(',', '').toLocaleLowerCase(locale);

  const eventCard = (shop: { total: number; ball: boolean }): News['event'] => {
    const tonnes = (kg: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(kg / 1000);
    return {
      title: t(shop.ball ? 'shopBall' : 'shopTitle'),
      line: shop.ball ? t('shopBallLine') : t('shopLine', { t: tonnes(shop.total), goal: tonnes(GOAL_KG) }),
      level: Math.min(1, shop.total / GOAL_KG)
    };
  };

  const dayAt = (at: Date, withTime: boolean) => {
    const day = dayWord(dayKey(at), short, at);
    return withTime ? t('at', { day, time: clock.format(at) }) : day;
  };

  if (!authConfigured()) return { next: null, days: [], feed: [], now: now.getTime(), askBirthday: false, event: null };

  // ── Скоро в календаре ──
  const keys = Array.from({ length: AHEAD_DAYS }, (_, i) => shiftDay(todayKey, i));
  const byDay = await rangeEvents(keys);
  const seen = new Set<string>();
  const days: NewsDay[] = [];
  let next: NewsNext | null = null;
  let nextAllDay: NewsNext | null = null;

  for (const key of keys) {
    const midnight = zurichMidnight(key).getTime();
    const noon = new Date(midnight + 12 * 3600_000);
    // Многодневное событие лежит в каждом своём дне — здесь оно называется
    // один раз, в первый видимый день, иначе отпуск занимал бы всю неделю.
    // Целодневное событие сегодня ещё идёт, хоть его начало — полночь — и в
    // прошлом; со временем — пока не кончилось.
    const events = (byDay[key] ?? []).filter(
      (e) => !seen.has(e.id) && (e.allDay || (e.endsAt ?? e.startsAt).getTime() > now.getTime())
    );
    events.forEach((e) => seen.add(e.id));
    if (events.length === 0) continue;

    const spans = (e: CalendarEvent) => e.allDay || e.startsAt.getTime() < midnight;
    const range = (e: CalendarEvent) =>
      spans(e)
        ? t('allDay')
        : e.endsAt
          ? `${clock.format(e.startsAt)}–${clock.format(e.endsAt)}`
          : clock.format(e.startsAt);

    days.push({
      label: dayWord(key, long, noon),
      items: events.map((e) => ({ id: e.id, time: range(e), title: e.title, href: calendarHref(key) }))
    });

    // Ближайшее — событие со временем: к нему надо успеть. Целодневное
    // становится «дальше», только если со временем на неделе ничего нет.
    for (const e of events) {
      const card = {
        title: e.title,
        when: `${dayWord(key, short, noon)}, ${range(e)}`,
        where: e.location,
        href: calendarHref(key)
      };
      if (!spans(e) && !next) next = card;
      if (spans(e) && !nextAllDay) nextAllDay = card;
    }
  }

  // ── Что нового ──
  const ctx: Context = { userId, locale, now, since: new Date(now.getTime() - FEED_DAYS * 86_400_000), t, dayAt };
  const [parts, born, shop] = await Promise.all([
    Promise.all(
      SOURCES.map((source) =>
        source(ctx).catch((error) => {
          // Сломанный источник стоит ленте его записей, а не всей ленты.
          console.warn('[podshar] news source failed:', error instanceof Error ? error.message : error);
          return [] as NewsEntry[];
        })
      )
    ),
    userId ? hasBirthday(userId) : true,
    userId ? shopPulse(userId).catch(() => null) : null
  ]);
  const feed = parts
    .flat()
    .sort((a, b) => b.at - a.at)
    .slice(0, FEED_LIMIT);

  return { next: next ?? nextAllDay, days, feed, now: now.getTime(), askBirthday: !born, event: shop?.phase === 'open' ? eventCard(shop) : null };
}
