import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/routing';
import type { Locale } from '@/i18n/routing';
import { lastTrain, race, serviceNight, type LastTrain } from '@/lib/travel/plan';
import { everyone } from '@/lib/travel/saved';
import type { TripEvent } from '@/lib/travel/trip';
import type { Journey, Station } from '@/lib/types';

/**
 * Событие на странице поездов: когда выезжать, кто первый, последний домой.
 *
 * Серверные компоненты, и каждый, кто ходит в SBB, стоит за своим
 * `<Suspense>` на странице: карточка события рисуется сразу из базы, а
 * расписание доезжает следом. `locale` приходит пропом — `getLocale()` за
 * `Suspense` на Vercel не собирается (упал прод 23 сентября 2026).
 */

const clockFor = (locale: Locale) =>
  new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Zurich' });

/** Шапка события — только база, без SBB. */
export async function EventCard({
  event,
  locale,
  children
}: {
  event: TripEvent | null;
  locale: Locale;
  children?: React.ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: 'trains.trip' });

  if (!event) {
    return <p className="px-2 text-base text-ink-muted sm:px-3">{t('gone')}</p>;
  }

  const when = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Zurich'
  }).format(event.startsAt);

  return (
    <section className="block-card animate-rise-in flex flex-col gap-3 px-5 py-4 [animation-delay:40ms] sm:px-6">
      <div className="flex flex-col gap-1">
        <p className="ps-label text-ink-faint">{t('label')}</p>
        <p className="text-lg font-medium leading-tight text-ink">{event.title}</p>
        <p className="text-sm text-ink-muted">
          {[event.allDay ? when : `${when}, ${clockFor(locale).format(event.startsAt)}`, event.location, event.station?.name]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {event.allDay ? (
        <p className="text-sm text-ink-muted">{t('allDay')}</p>
      ) : !event.station ? (
        <p className="text-sm text-ink-muted">{t('noStationEvent')}</p>
      ) : (
        children
      )}
    </section>
  );
}

/**
 * «Выезжай в …» для того, кто смотрит, и под ним — кто из троих первый.
 *
 * Одна гонка на всех: строка «ты» в ней и есть ответ на «когда выезжать»,
 * отдельный запрос за ним был бы тем же самым запросом.
 */
export async function EventRace({
  event,
  station,
  viewerId,
  locale
}: {
  event: TripEvent;
  station: Station;
  viewerId: string | null;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: 'trains.trip' });
  const clock = clockFor(locale);
  const runners = await race(await everyone(), station, event.startsAt);
  const started = event.startsAt.getTime() <= Date.now();

  const me = runners.find((runner) => runner.id === viewerId);
  const firstArrival = runners.find((runner) => runner.journey)?.journey?.arrives ?? null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-base font-medium text-ink">
        {!me || me.state === 'noStation' ? (
          <Link href="/trains?view=board#station" className="underline underline-offset-4">
            {t('noHome')}
          </Link>
        ) : me.state === 'there' ? (
          t('there')
        ) : me.state === 'failed' ? (
          t('failed')
        ) : me.journey ? (
          <>
            {t(started ? 'leaveNow' : 'leaveAt', { time: clock.format(me.journey.departs) })}
            <span className="font-normal text-ink-muted">
              {' · '}
              {details(me.journey, t)}
              {' · '}
              {t('arrive', { time: clock.format(me.journey.arrives) })}
            </span>
          </>
        ) : (
          t('none')
        )}
      </p>

      <div className="flex flex-col gap-2 border-t border-rule-soft pt-3">
        <p className="ps-label">{started ? t('raceNow') : t('raceTitle')}</p>
        <ol className="flex flex-col">
          {runners.map((runner, index) => {
            const behind =
              runner.journey && firstArrival !== null
                ? Math.round((runner.journey.arrives - firstArrival) / 60_000)
                : null;
            const name = runner.id === viewerId ? t('you', { name: runner.name }) : runner.name;
            return (
              <li
                key={runner.id}
                className={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 ${index > 0 ? 'border-t border-rule-soft' : ''}`}
              >
                <span className="min-w-0 flex-1 truncate text-base text-ink">{name}</span>
                {runner.journey && behind !== null ? (
                  <span className="ps-label shrink-0 tabular-nums text-ink-faint">
                    {behind === 0 ? t('first') : t('behind', { min: behind })}
                  </span>
                ) : runner.state === 'there' ? (
                  <span className="ps-label shrink-0 text-ink-faint">{t('first')}</span>
                ) : null}
                {/* Время — второй строкой: на телефоне имя, два часа и отметка
                    в одну строку не влезали, и имя резалось до «тест · кач…». */}
                <span className="basis-full text-sm tabular-nums text-ink-muted">
                  {runner.journey
                    ? `${t('leaves', { time: clock.format(runner.journey.departs) })} · ${details(runner.journey, t)} · ${t(
                        'arrive',
                        { time: clock.format(runner.journey.arrives) }
                      )}`
                    : runner.state === 'there'
                      ? t('livesThere')
                      : runner.state === 'noStation'
                        ? t('noStation')
                        : runner.state === 'failed'
                          ? t('failed')
                          : t('none')}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/** Последний домой после события: со станции события до своей. */
export async function LastHome({
  event,
  station,
  home,
  locale
}: {
  event: TripEvent;
  station: Station;
  home: Station | null;
  locale: Locale;
}) {
  if (!home || home.id === station.id) return null;
  const t = await getTranslations({ locale, namespace: 'trains.trip' });
  // Ночь того дня, когда событие кончается: вечеринка до двух — это всё ещё
  // ночь пятницы, а не утро субботы.
  const night = serviceNight(event.endsAt ?? event.startsAt);

  let last: LastTrain | null;
  try {
    last = await lastTrain(station.id, home.id, night);
  } catch (error) {
    console.warn('[podshar] SBB не ответили на «последний домой»:', error instanceof Error ? error.message : error);
    return <p className="text-sm text-ink-muted">{t('lastFailed')}</p>;
  }

  return (
    <p className="border-t border-rule-soft pt-3 text-sm text-ink-muted">
      {last ? lastText(last, t, clockFor(locale), last.allNight ? 'lastHomeAllNight' : 'lastHome') : t('lastNone')}
    </p>
  );
}

/**
 * «Последний сегодня» под найденным маршрутом.
 *
 * Своим `<Suspense>`: это отдельный запрос «прибыть к 04:00 следующего утра»,
 * и список поездок не должен его ждать.
 */
export async function LastLine({
  from,
  to,
  night,
  today,
  locale
}: {
  from: string;
  to: string;
  night: string;
  today: boolean;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: 'trains.trip' });
  const clock = clockFor(locale);

  let last: LastTrain | null;
  try {
    last = await lastTrain(from, to, night);
  } catch (error) {
    console.warn('[podshar] SBB не ответили на «последний»:', error instanceof Error ? error.message : error);
    return null;
  }
  if (!last) return <p className="px-1 text-sm text-ink-faint">{t('lastNone')}</p>;

  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'Europe/Zurich' }).format(
    new Date(`${night}T12:00:00Z`)
  );
  const gone = today && last.journey.departs + last.journey.delay * 60_000 < Date.now();

  return (
    <p className="px-1 text-sm text-ink-muted">
      {gone
        ? t('lastGone', { time: clock.format(last.journey.departs) })
        : last.allNight
          ? lastText(last, t, clock, 'lastAllNight')
          : today
            ? lastText(last, t, clock, 'lastToday')
            : lastText(last, t, clock, 'lastOn', { day })}
    </p>
  );
}

type T = Awaited<ReturnType<typeof getTranslations>>;

function details(journey: Journey, t: T): string {
  return [journey.legs[0]?.line, journey.platform ? t('platform', { platform: journey.platform }) : null]
    .filter(Boolean)
    .join(' · ');
}

function lastText(
  last: LastTrain,
  t: T,
  clock: Intl.DateTimeFormat,
  key: 'lastHome' | 'lastHomeAllNight' | 'lastToday' | 'lastOn' | 'lastAllNight',
  extra: Record<string, string> = {}
): string {
  const line = details(last.journey, t);
  const text = t(key, { from: clock.format(last.journey.departs), to: clock.format(last.journey.arrives), ...extra });
  return line ? `${text} · ${line}` : text;
}
