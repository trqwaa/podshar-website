'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'framer-motion';
import { useLocale, useTranslations } from 'next-intl';

import { Modal } from '@/components/Modal';
import type { Journey, Leg } from '@/lib/types';

/**
 * Полный путь поездки: каждый поезд, каждая пересадка, пути и опоздания.
 *
 * Появилось на «как доехать»: строка «выезжай в 18:52 · S9» отвечает, когда
 * выходить, но не говорит, где пересаживаться и успеваешь ли, если первый
 * поезд опоздал. Здесь путь расписан целиком, как на табло SBB, и пересадка
 * считается **по ожидаемому времени**, а не по расписанию: опоздал на четыре
 * минуты поезд с пятиминутной пересадкой — и она «впритык», а не «5 мин».
 *
 * Окно открывается в портале на `document.body`: кнопки стоят внутри карточек
 * с `animate-rise-in`, а их `transform` делает `fixed` относительным карточке
 * (правило из `CLAUDE.md`).
 */

const ZONE = 'Europe/Zurich';
/** Меньше стольких минут на пересадку — «впритык». */
const TIGHT_MIN = 3;

export function TripButton({
  journey,
  title,
  className,
  label,
  children
}: {
  journey: Journey;
  /** Заголовок окна. Пусто — «откуда → куда» первой и последней станции. */
  title?: string;
  className?: string;
  /** Осмысленная подпись для скринридера: видимый текст бывает просто временем. */
  label: string;
  children: React.ReactNode;
}) {
  const t = useTranslations('trains');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const clock = useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONE }),
    [locale]
  );

  const from = journey.legs[0]?.from ?? '?';
  const to = journey.legs[journey.legs.length - 1]?.to ?? '?';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={label}
        className={className ?? 'w-full rounded text-start transition-colors hover:bg-sunk'}
      >
        {children}
      </button>
      {mounted
        ? createPortal(
            <AnimatePresence>
              {open ? (
                <Modal
                  key="full-path"
                  title={title ?? `${from} → ${to}`}
                  hint={t('tripHint', {
                    from: clock.format(journey.departs),
                    to: clock.format(journey.arrives),
                    min: journey.minutes
                  })}
                  close={t('close')}
                  onClose={() => setOpen(false)}
                >
                  <FullPath journey={journey} />
                </Modal>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}
    </>
  );
}

/**
 * Нитка маршрута: точки станций, линия поезда между ними, разрывы на пересадках.
 *
 * Рисуется рамками и заливками, без теней — как и всё остальное на сайте.
 * Левая колонка фиксированной ширины держит вертикаль: без неё точки
 * разъезжаются, когда у станций разной длины названия.
 */
export function FullPath({ journey }: { journey: Journey }) {
  const t = useTranslations('trains');
  const locale = useLocale();
  const clock = useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONE }),
    [locale]
  );

  const late = Math.max(0, ...journey.legs.map((leg) => leg.arrivalDelay), journey.delay);

  return (
    <div className="flex flex-col gap-4">
      {/* Сводка одной строкой: сколько ехать, сколько пересадок, по расписанию ли. */}
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-muted">
        <span>{t('transfers', { count: journey.transfers })}</span>
        <span>
          {journey.minutes >= 60
            ? t('ridesLong', { h: Math.floor(journey.minutes / 60), min: journey.minutes % 60 })
            : t('rides', { min: journey.minutes })}
        </span>
        <span className={late > 0 ? 'font-medium text-loss' : ''}>
          {late > 0 ? t('sheet.late', { min: late }) : t('sheet.onTime')}
        </span>
      </p>

      <ol className="flex flex-col border-t border-rule-soft pt-4">
        {journey.legs.map((leg, index) => {
          const next = journey.legs[index + 1];
          return (
            <li key={`${leg.line}-${index}`} className="flex flex-col">
              <Stop
                time={clock.format(leg.departs)}
                late={leg.delay}
                name={leg.from}
                platform={leg.platform}
                solid
              />

              <div className="flex gap-4">
                <Rail solid />
                <div className="flex flex-wrap items-center gap-2 py-3">
                  <Badge>{leg.line}</Badge>
                  {leg.head ? <span className="text-sm text-ink-muted">{t('towards', { head: leg.head })}</span> : null}
                  <span className="text-sm text-ink-faint">
                    {t('rides', { min: Math.max(0, Math.round((leg.arrives - leg.departs) / 60_000)) })}
                  </span>
                </div>
              </div>

              <Stop
                time={clock.format(leg.arrives)}
                late={leg.arrivalDelay}
                name={leg.to}
                platform={leg.arrivalPlatform}
                solid={!next}
              />

              {next ? <Change from={leg} to={next} /> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Пересадка: сколько реально стоять и с какого пути на какой.
 *
 * Минуты — по ожидаемому времени: приход с опозданием минус уход с
 * опозданием. Это то число, из-за которого бегут по перрону, и именно его
 * расписание врёт, когда первый поезд опоздал.
 */
function Change({ from, to }: { from: Leg; to: Leg }) {
  const t = useTranslations('trains');
  const real = Math.round((to.departs + to.delay * 60_000 - (from.arrives + from.arrivalDelay * 60_000)) / 60_000);
  const tight = real < TIGHT_MIN;
  const moving = from.arrivalPlatform && to.platform && from.arrivalPlatform !== to.platform;

  return (
    <div className="flex gap-4">
      <Rail />
      <p className={`flex flex-wrap gap-x-2 py-3 text-sm ${tight ? 'font-medium text-loss' : 'text-ink-faint'}`}>
        <span>{real < 0 ? t('sheet.missed') : t('wait', { min: Math.max(0, real) })}</span>
        {moving ? <span>{t('sheet.platforms', { from: from.arrivalPlatform ?? '', to: to.platform ?? '' })}</span> : null}
        {tight && real >= 0 ? <span>{t('sheet.tight')}</span> : null}
      </p>
    </div>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded border border-rule px-1.5 py-0.5 text-xs font-medium text-ink-muted">{children}</span>
  );
}

/** Станция на нитке: точка, время (с опозданием, если есть), название, путь. */
function Stop({
  time,
  late,
  name,
  platform,
  solid
}: {
  time: string;
  late: number;
  name: string;
  platform: string | null;
  solid: boolean;
}) {
  const t = useTranslations('trains');
  return (
    <div className="flex items-center gap-4">
      <span className="flex w-3 shrink-0 justify-center" aria-hidden="true">
        <span className={`block h-3 w-3 rounded-full border-2 border-ink ${solid ? 'bg-ink' : 'bg-canvas'}`} />
      </span>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <span className="text-base font-medium tabular-nums text-ink">{time}</span>
        {late > 0 ? <span className="text-sm font-medium tabular-nums text-loss">{t('delay', { min: late })}</span> : null}
        <span className="text-base text-ink">{name}</span>
        {platform ? <span className="text-sm text-ink-faint">{t('platform', { platform })}</span> : null}
      </span>
    </div>
  );
}

/** Отрезок вертикали слева: сплошной под поездом, пунктирный на пересадке. */
function Rail({ solid = false }: { solid?: boolean }) {
  return (
    <span className="flex w-3 shrink-0 justify-center" aria-hidden="true">
      <span className={`w-0.5 ${solid ? 'bg-ink' : 'border-l-2 border-dashed border-rule bg-transparent'}`} />
    </span>
  );
}
