'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { Link } from '@/i18n/routing';

type Answer =
  | { state: 'ok'; started: boolean; departs: number; arrives: number; delay: number; platform: string | null; line: string | null }
  | { state: 'noHome' | 'there' | 'none' | 'failed' | 'signedOut' };

/**
 * «Выезжай в 18:52 · S9 · на месте 19:14» под событием со станцией.
 *
 * Спрашивается после монтирования, своим маршрутом (`/api/sbb/trip`): сетка
 * календаря не ждёт SBB. Пока ответа нет — тихое «спрашиваю», не ответили —
 * так и написано, и ссылка «как доехать» остаётся в любом случае: на
 * странице поездов есть всё остальное — кто первый и последний домой.
 *
 * Прошедшие события не спрашиваются вовсе: «когда выезжать» на вчерашний
 * кинотеатр — потраченный запрос из тысячи в сутки. Проверка — после
 * монтирования, потому что «сейчас» у сервера и браузера разное.
 */
export function LeaveBy({ eventId, startsAt, endsAt }: { eventId: string; startsAt: string; endsAt: string | null }) {
  const t = useTranslations('trains.trip');
  const locale = useLocale();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const end = endsAt ? Date.parse(endsAt) : Date.parse(startsAt) + 3 * 60 * 60_000;
    if (end < Date.now()) {
      setOver(true);
      return;
    }
    const stop = new AbortController();
    fetch(`/api/sbb/trip?event=${encodeURIComponent(eventId)}`, { signal: stop.signal })
      .then((response) => response.json() as Promise<Answer>)
      .then(setAnswer)
      .catch(() => {
        if (!stop.signal.aborted) setAnswer({ state: 'failed' });
      });
    return () => stop.abort();
  }, [eventId, startsAt, endsAt]);

  if (over) return null;

  const clock = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Zurich'
  });

  let line: React.ReactNode;
  if (!answer) line = <span className="animate-pulse text-ink-faint">{t('asking')}</span>;
  else if (answer.state === 'ok') {
    const details = [answer.line, answer.platform ? t('platform', { platform: answer.platform }) : null]
      .filter(Boolean)
      .join(' · ');
    line = (
      <span className="text-ink">
        {t(answer.started ? 'leaveNow' : 'leaveAt', { time: clock.format(answer.departs) })}
        {details ? <span className="text-ink-muted"> · {details}</span> : null}
        <span className="text-ink-muted"> · {t('arrive', { time: clock.format(answer.arrives) })}</span>
      </span>
    );
  } else if (answer.state === 'noHome') line = <span className="text-ink-muted">{t('noHome')}</span>;
  else if (answer.state === 'there') line = <span className="text-ink-muted">{t('there')}</span>;
  else if (answer.state === 'none') line = <span className="text-ink-muted">{t('none')}</span>;
  else line = <span className="text-ink-muted">{t('failed')}</span>;

  return (
    <span className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm leading-snug">
      {line}
      <Link
        href={`/trains?event=${encodeURIComponent(eventId)}`}
        className="ps-label text-ink-faint underline-offset-4 transition-colors hover:text-ink hover:underline"
      >
        {t('howTo')}
      </Link>
    </span>
  );
}
