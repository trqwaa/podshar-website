'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';

import { saveEvent, deleteEvent, type CalendarState } from '@/lib/calendar/actions';
import type { Locale } from '@/i18n/routing';
import { ChevronIcon } from '@/components/Icons';
import { StationField } from '@/components/trains/StationField';
import { Link } from '@/i18n/routing';
import { EVENT_ICONS, type EventIconKey } from '@/lib/calendar/icons';
import type { Station } from '@/lib/types';
import { DayField } from './DayField';
import { EventIcon } from './EventIcon';
import { LeaveBy } from './LeaveBy';

const ZONE = 'Europe/Zurich';

/** То, что пережило дорогу с сервера: даты приезжают датами, всё прочее строками. */
export type DayEvent = {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  author: string;
  /** К какой станции ехать (`calendar/extras.ts`). Есть — под событием «когда выезжать». */
  station: Station | null;
  /** Значок из закрытого набора (`calendar/icons.ts`), рисуется слева от события. */
  icon: EventIconKey | null;
};

/**
 * Выбранный день: что в нём есть и что можно добавить.
 *
 * Клиентский, потому что здесь живут две вещи, которых у сервера быть не может:
 * какое событие сейчас правят и раскрыты ли необязательные поля. Сами данные
 * приходят сверху уже готовыми — компонент ничего не загружает.
 *
 * Время везде печатается **в цюрихском поясе явно**, а не в поясе зрителя.
 * Иначе один и тот же сбор в 20:00 человек из Киева увидел бы в 21:00, и это
 * была бы не любезность, а расхождение в общем календаре.
 */
export function DayPanel({
  day,
  events,
  canEdit
}: {
  day: string;
  events: DayEvent[];
  canEdit: boolean;
}) {
  const t = useTranslations('calendar');
  const locale = useLocale() as Locale;
  const [editing, setEditing] = useState<DayEvent | null>(null);
  const [adding, setAdding] = useState(false);

  // Переключились на другой день — черновик к нему уже не относится.
  useEffect(() => {
    setEditing(null);
    setAdding(false);
  }, [day]);

  // Есть значок хоть у одного события дня — место под него держат все строки:
  // иначе названия со значком и без начинались с разных мест и колонка «что»
  // шла лесенкой.
  const withIcons = events.some((event) => event.icon);

  const heading = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: ZONE
  }).format(new Date(`${day}T12:00:00Z`));

  const clock = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: ZONE
  });

  return (
    <section className="block-card animate-rise-in flex flex-col gap-5 p-6 [animation-delay:60ms] sm:px-8">
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 className="text-xl font-semibold leading-tight text-ink">{heading}</h2>
        {canEdit && !adding && !editing ? (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="ps-label rounded border-2 border-rule px-3 py-2 transition-colors hover:bg-sunk"
          >
            {t('add')}
          </button>
        ) : null}
      </header>

      {events.length === 0 && !adding ? <p className="ps-label">{t('empty')}</p> : null}

      {events.length > 0 ? (
        <ul className="flex flex-col">
          {events.map((event, index) =>
            editing?.id === event.id ? (
              <li key={event.id} className={index > 0 ? 'ps-rule pt-4' : ''}>
                <EventForm
                  day={day}
                  event={event}
                  onDone={() => setEditing(null)}
                  onCancel={() => setEditing(null)}
                />
              </li>
            ) : (
              <li key={event.id} className={`flex gap-3 py-3 ${index > 0 ? 'ps-rule' : ''}`}>
                {/* Ширины под «19:30» не хватает на «весь день», и он переносился
                    на две строки. Колонка считается по длинному из двух. */}
                {/* Время по центру первой строки события: со значками строка
                    высотой с кружок (30 px), без них — с название (22 px).
                    Сверху по краю оно смотрелось выше «кино». */}
                <span
                  className={`ps-label flex w-20 shrink-0 items-center self-start tabular-nums ${
                    withIcons ? 'h-[1.875rem]' : 'h-[1.375rem]'
                  }`}
                >
                  {event.allDay ? t('allDay') : clock.format(new Date(event.startsAt))}
                </span>

                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  {/* Событие со станцией и часом — само ссылка на «как доехать»:
                      отдельная кнопка под ним была лишним шагом (решение NellleT,
                      11 декабря 2026). Без станции — просто текст. */}
                  {event.station && !event.allDay ? (
                    <Link
                      href={`/trains?event=${encodeURIComponent(event.id)}`}
                      aria-label={t('openTrip', { title: event.title })}
                      className="group -mx-2 -my-1 flex items-start gap-2 rounded px-2 py-1 transition-colors hover:bg-sunk focus-visible:bg-sunk"
                    >
                      <Body event={event} slot={withIcons} />
                      <ChevronIcon className="mt-1 h-4 w-4 text-ink-faint transition-colors group-hover:text-ink" />
                    </Link>
                  ) : (
                    <div className="flex items-start gap-2">
                      <Body event={event} slot={withIcons} />
                    </div>
                  )}

                  {/* Автор и действия — одной строкой и по одной линии: раньше
                      «убрать» сидело в своей форме с другой высотой строки и
                      стояло ниже «изменить». */}
                  {/* Со значками строка автора сдвинута под название (кружок 28 px +
                      зазор 8 px): под кружком она выглядела съехавшей влево. */}
                  <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${withIcons ? 'ps-9' : ''}`}>
                    <span className="ps-label normal-case">{event.author}</span>
                    {canEdit ? (
                      // Обе кнопки — одной группой справа: по отдельности
                      // «убрать» на телефоне уезжало на следующую строку.
                      <span className="ms-auto flex shrink-0 items-center gap-4">
                        <button
                          type="button"
                          onClick={() => {
                            setAdding(false);
                            setEditing(event);
                          }}
                          className={ACTION}
                        >
                          {t('edit')}
                        </button>
                        <RemoveButton id={event.id} label={t('remove')} />
                      </span>
                    ) : null}
                  </div>
                </div>
              </li>
            )
          )}
        </ul>
      ) : null}

      {adding ? (
        <EventForm day={day} onDone={() => setAdding(false)} onCancel={() => setAdding(false)} />
      ) : null}
    </section>
  );
}

/** «изменить» и «убрать» — одна и та же кнопка по виду, иначе они разъезжаются. */
const ACTION = 'ps-label leading-none text-ink-faint transition-colors hover:text-ink';

/** Значок, название, место и станция, «когда выезжать» — содержимое строки события. */
function Body({ event, slot }: { event: DayEvent; slot: boolean }) {
  return (
    <>
      {event.icon ? (
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-rule text-ink">
          <EventIcon name={event.icon} className="h-4 w-4" />
        </span>
      ) : slot ? (
        <span className="mt-0.5 h-7 w-7 shrink-0" aria-hidden="true" />
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block text-base leading-snug text-ink">{event.title}</span>
        {event.location || event.description || event.station ? (
          <span className="mt-0.5 block text-sm leading-snug text-ink-muted">
            {[event.location, event.station?.name, event.description].filter(Boolean).join(' · ')}
          </span>
        ) : null}
        {/* Без часа успевать не к чему: «весь день» — это не поезд. */}
        {event.station && !event.allDay ? (
          <LeaveBy eventId={event.id} startsAt={event.startsAt} endsAt={event.endsAt} />
        ) : null}
      </span>
    </>
  );
}

function RemoveButton({ id, label }: { id: string; label: string }) {
  const [state, action] = useActionState<CalendarState, FormData>(deleteEvent, {});

  return (
    <form action={action} className="flex items-center">
      <input type="hidden" name="id" value={id} />
      <Submit label={label} className={ACTION} />
      {state.error ? <span className="sr-only">{state.error}</span> : null}
    </form>
  );
}

/**
 * Одна форма на добавление и на правку.
 *
 * Разница между ними — скрытое поле `id`, и только оно: две формы разъехались бы
 * в первый же раз, когда в одну добавят поле, а про вторую забудут.
 *
 * Видны три поля — что, когда, во сколько. Остальное под «подробнее»: обычная
 * запись в общий календарь это «баскет, в четверг, в семь», и требовать от неё
 * место, конец и описание значит сделать частый случай неудобным ради редкого.
 */
function EventForm({
  day,
  event,
  onDone,
  onCancel
}: {
  day: string;
  event?: DayEvent;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('calendar');
  const [state, action] = useActionState<CalendarState, FormData>(saveEvent, {});
  const [more, setMore] = useState(
    Boolean(event?.location || event?.description || event?.endsAt || event?.station)
  );
  const first = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);

  // Сервер сказал «сохранено» — закрываем. Своего состояния «получилось» у формы
  // нет: страница всё равно перерисуется с новыми данными.
  useEffect(() => {
    if (state.ok) onDone();
  }, [state.ok, onDone]);

  const hhmm = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: ZONE
        }).format(new Date(iso))
      : '';

  const isoDay = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat('en-CA', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          timeZone: ZONE
        }).format(new Date(iso))
      : '';

  return (
    <form action={action} className="flex flex-col gap-3 py-2">
      {event ? <input type="hidden" name="id" value={event.id} /> : null}

      <Field label={t('what')}>
        <input
          ref={first}
          name="title"
          defaultValue={event?.title ?? ''}
          maxLength={120}
          required
          className="w-full rounded border-2 border-rule bg-canvas px-3 py-2.5 text-base text-ink outline-none transition-colors focus:border-ink"
        />
      </Field>

      <IconPicker value={event?.icon ?? null} />

      <div className="grid gap-3 sm:grid-cols-2">
        <DayField name="day" label={t('when')} value={event ? isoDay(event.startsAt) : day} />
        <Field label={t('at')}>
          <input
            type="time"
            name="time"
            defaultValue={event && !event.allDay ? hhmm(event.startsAt) : ''}
            className="w-full rounded border-2 border-rule bg-canvas px-3 py-2.5 text-base text-ink outline-none transition-colors focus:border-ink"
          />
        </Field>
      </div>

      {more ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <DayField
              name="endDay"
              label={t('untilDay')}
              value={isoDay(event?.endsAt ?? null)}
              clearable
            />
            <Field label={t('untilTime')}>
              <input
                type="time"
                name="endTime"
                defaultValue={hhmm(event?.endsAt ?? null)}
                className="w-full rounded border-2 border-rule bg-canvas px-3 py-2.5 text-base text-ink outline-none transition-colors focus:border-ink"
              />
            </Field>
          </div>
          <Field label={t('where')}>
            <input
              name="location"
              defaultValue={event?.location ?? ''}
              maxLength={120}
              className="w-full rounded border-2 border-rule bg-canvas px-3 py-2.5 text-base text-ink outline-none transition-colors focus:border-ink"
            />
          </Field>
          {/* Станция — отдельно от «где»: «где» — это «Kino Abaton», его SBB
              не поймёт, а угадывать станцию по тексту нельзя. Выбор из
              списка, как на поездах; по ней считается «когда выезжать». */}
          <StationField name="stop" label={t('station')} station={event?.station ?? null} />
          <Field label={t('details')}>
            <textarea
              name="description"
              defaultValue={event?.description ?? ''}
              maxLength={1000}
              rows={2}
              className="w-full resize-y rounded border-2 border-rule bg-canvas px-3 py-2.5 text-base text-ink outline-none transition-colors focus:border-ink"
            />
          </Field>
        </>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Submit
          label={t('save')}
          className="ps-label rounded border-2 border-transparent bg-accent px-3.5 py-2.5 text-accent-ink transition-opacity hover:opacity-85 disabled:opacity-40"
        />
        <button
          type="button"
          onClick={onCancel}
          className="ps-label rounded border-2 border-rule px-3.5 py-2.5 transition-colors hover:bg-sunk"
        >
          {t('cancel')}
        </button>
        {!more ? (
          <button
            type="button"
            onClick={() => setMore(true)}
            className="ps-label ms-auto text-ink-faint transition-colors hover:text-ink"
          >
            {t('moreFields')}
          </button>
        ) : null}
      </div>

      {state.error ? (
        <p role="alert" className="text-sm text-reactor">
          {t(`errors.${state.error}`)}
        </p>
      ) : null}
    </form>
  );
}

/**
 * Выбор значка: ряд кружков под названием, повторное нажатие снимает выбор.
 *
 * Не под «подробнее»: значок — то, что видно в сетке, и прятать его выбор за
 * лишнее нажатие значит, что им не будут пользоваться. Наружу едет ключ из
 * закрытого набора скрытым полем; сервер всё равно проверяет его по списку.
 */
function IconPicker({ value }: { value: EventIconKey | null }) {
  const t = useTranslations('calendar');
  const [icon, setIcon] = useState<EventIconKey | null>(value);

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="ps-label mb-1">{t('icon')}</legend>
      <input type="hidden" name="icon" value={icon ?? ''} />
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('icon')}>
        {EVENT_ICONS.map((key) => {
          const on = icon === key;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={t(`icons.${key}`)}
              title={t(`icons.${key}`)}
              onClick={() => setIcon(on ? null : key)}
              className={`grid h-10 w-10 place-items-center rounded-full border-2 transition-colors ps-press ${
                on ? 'border-ink bg-ink text-canvas' : 'border-rule text-ink-muted hover:bg-sunk hover:text-ink'
              }`}
            >
              <EventIcon name={key} className="h-[1.125rem] w-[1.125rem]" />
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="ps-label">{label}</span>
      {children}
    </label>
  );
}

function Submit({ label, className }: { label: string; className: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {label}
    </button>
  );
}
