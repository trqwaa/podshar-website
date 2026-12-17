'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';

import { addFound, editMark, titleInfo } from '@/lib/cinema/actions';
import { posterUrl } from '@/lib/cinema/poster';
import type { TitleInfo } from '@/lib/cinema/types';
import { RateDialog, type RatePreview } from './RateDialog';
import { BUTTON, CHIP, GHOST } from './styles';

/**
 * Окно фильма: всё про тайтл одним окном — постер, рейтинги (подшар с
 * оценкой каждого, IMDb, TMDB), твоя оценка и «оценить» (то же окно оценки
 * поверх), «хочу глянуть», описание, люди, трейлер. Открывается нажатием на
 * тайтл где угодно — в профиле, поиске, у критика, в афише (NellleT, 17
 * декабря 2026: «модальное окно с оценкой, описанием и всей инфой»).
 *
 * По id каталога или по TMDB: фильм из афиши, которого в каталоге нет,
 * спрашивается у TMDB по нажатию и в каталог не пишется, пока по нему не
 * нажали «хочу» или «оценить».
 *
 * Портал на `document.body`, прокрутка заперта на `<html>`. Esc закрывает,
 * но не тогда, когда поверх открыто окно оценки, — его Esc закрывает только
 * его.
 */
export function TitleDialog({
  id,
  tmdb,
  preview,
  extra,
  onClose
}: {
  id?: string | null;
  tmdb?: string | null;
  preview: RatePreview;
  /** Своё внизу окна: сеансы в афише. */
  extra?: React.ReactNode;
  onClose: () => void;
}) {
  const t = useTranslations('cinema.titleInfo');
  const tg = useTranslations('cinema');
  const tf = useTranslations('cinema.feed');
  const locale = useLocale();
  const router = useRouter();
  const [info, setInfo] = useState<TitleInfo | null>(null);
  const [error, setError] = useState(false);
  const [rating, setRating] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (ask: { id?: string; tmdb?: string }) => {
      const res = await titleInfo({ ...ask, locale }).catch(() => ({ error: 'failed' }) as { error: string; info?: TitleInfo });
      if (res.info) setInfo(res.info);
      else setError(true);
    },
    [locale]
  );

  useEffect(() => {
    let alive = true;
    void titleInfo({ ...(id ? { id } : tmdb ? { tmdb } : {}), locale })
      .catch(() => ({ error: 'failed' }) as { error: string; info?: TitleInfo })
      .then((res) => {
        if (!alive) return;
        if (res.info) setInfo(res.info);
        else setError(true);
      });
    return () => {
      alive = false;
    };
  }, [id, tmdb, locale]);

  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    const opener = document.activeElement as HTMLElement | null;
    html.style.overflow = 'hidden';
    panel.current?.focus();
    return () => {
      html.style.overflow = before;
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (rating) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [rating, onClose]);

  /** Фильму из TMDB нужен id каталога — завести по нажатию. */
  const ensure = async (): Promise<string | null> => {
    if (info?.id) return info.id;
    if (!info?.tmdb) return null;
    const res = await addFound({ tmdb: info.tmdb }).catch(() => ({}) as { id?: string });
    return res.id ?? null;
  };

  const want = async () => {
    if (!info || busy) return;
    setBusy(true);
    const target = await ensure();
    if (target) {
      await editMark({ id: target, action: info.mine.want ? 'unwant' : 'want' }).catch(() => undefined);
      await load({ id: target });
      router.refresh();
    }
    setBusy(false);
  };

  const rate = async () => {
    if (!info || busy) return;
    setBusy(true);
    const target = await ensure();
    setBusy(false);
    if (target) setRating(target);
  };

  const decimal = (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const score = (n: number) => (Number.isInteger(n) ? String(n) : decimal(n));
  const region = new Intl.DisplayNames([locale], { type: 'region' });
  const country = (c: string) => {
    try {
      return (region.of(c) ?? c).toLowerCase();
    } catch {
      return c;
    }
  };
  const name = info?.name ?? preview.name;
  const poster = posterUrl(info?.poster ?? preview.poster, 'w342');
  const backdrop = posterUrl(info?.backdrop, 'w780');

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="title-dialog-name" className="fixed inset-0 z-[55] flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" tabIndex={-1} aria-label={t('close')} onClick={onClose} className="absolute inset-0 cursor-default bg-ink/55" />
      <div
        ref={panel}
        tabIndex={-1}
        className="relative flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-y-auto rounded-t-block border-2 border-rule bg-surface outline-none sm:rounded-block"
      >
        {/* Кадр сверху — если есть; без него шапка просто ниже. */}
        {backdrop ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={backdrop} alt="" className="h-32 w-full shrink-0 object-cover opacity-90 sm:h-44" />
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="ps-press absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-surface/90 text-xl leading-none text-ink"
        >
          ×
        </button>

        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <div className={`flex gap-4 ${backdrop ? '-mt-16 sm:-mt-20' : ''}`}>
            {poster ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={poster} alt="" className="relative h-40 w-[6.7rem] shrink-0 rounded-[8px] border-2 border-surface bg-sunk object-cover sm:h-52 sm:w-[8.7rem]" />
            ) : (
              <span aria-hidden="true" className="relative flex h-40 w-[6.7rem] shrink-0 items-end overflow-hidden rounded-[8px] border-2 border-surface bg-ink p-2 text-xs font-bold lowercase leading-tight text-surface sm:h-52 sm:w-[8.7rem]">
                {name}
              </span>
            )}
            <div className={`flex min-w-0 flex-1 flex-col gap-1 ${backdrop ? 'pt-16 sm:pt-20' : ''}`}>
              <h2 id="title-dialog-name" className="text-xl font-bold leading-tight sm:text-2xl">
                {name}
              </h2>
              {info?.original ? <p className="text-sm text-ink-muted">{info.original}</p> : null}
              <p className="text-sm text-ink-muted">
                {info
                  ? [
                      info.year,
                      tg(`types.${info.type}`),
                      info.series && info.seasons ? tf('seasons', { n: info.seasons }) : info.runtime ? tf('minutes', { n: info.runtime }) : null,
                      info.countries.slice(0, 2).map(country).join(', ') || null
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : error
                    ? t('failed')
                    : t('loading')}
              </p>
              {info?.genres.length ? (
                <ul className="mt-1 flex flex-wrap gap-1">
                  {info.genres.slice(0, 5).map((g) => (
                    <li key={g} className={`${CHIP} bg-sunk text-ink`}>
                      {tg.has(`genres.${g}`) ? tg(`genres.${g}`) : g}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>

          {info ? (
            <>
              {/* Рейтинги: свои — первыми, с оценкой каждого. */}
              <div className="grid grid-cols-3 gap-2">
                <Stat label={t('podshar')} value={info.podshar.avg !== null ? decimal(info.podshar.avg) : '—'} note={info.podshar.votes.map((v) => `${v.name.toLowerCase()} ${score(v.rating)}`).join(' · ') || t('nobody')} strong />
                <Stat label="imdb" value={info.imdb ? decimal(info.imdb.rating) : '—'} note={info.imdb ? t('votes', { n: info.imdb.votes }) : ''} />
                <Stat label="tmdb" value={info.tmdbRating ? decimal(info.tmdbRating) : '—'} note="" />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-sm">
                  {info.mine.rating !== null ? (
                    <span className="font-semibold">{t('mine', { n: score(info.mine.rating) })}</span>
                  ) : info.mine.watched ? (
                    <span className="text-ink-muted">{t('seen')}</span>
                  ) : (
                    <span className="text-ink-muted">{t('notSeen')}</span>
                  )}
                  {info.wants.length ? <span className="text-ink-muted">{` · ${t('wants', { names: info.wants.join(', ').toLowerCase(), n: info.wants.length })}`}</span> : null}
                </p>
                <button type="button" disabled={busy} onClick={() => void want()} className={GHOST}>
                  {info.mine.want ? t('wanted') : t('want')}
                </button>
                <button type="button" disabled={busy} onClick={() => void rate()} className={BUTTON}>
                  {info.mine.rating !== null ? t('rerate') : t('rate')}
                </button>
              </div>

              {info.overview ? <p className="text-[0.9375rem] leading-relaxed">{info.overview}</p> : <p className="text-sm text-ink-muted">{t('noOverview')}</p>}

              <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
                {info.directors.length ? (
                  <>
                    <dt className="ps-label pt-0.5">{info.series ? t('created') : t('directed')}</dt>
                    <dd>{info.directors.join(', ')}</dd>
                  </>
                ) : null}
                {info.writers.length && !info.series ? (
                  <>
                    <dt className="ps-label pt-0.5">{t('written')}</dt>
                    <dd>{info.writers.join(', ')}</dd>
                  </>
                ) : null}
                {info.cast.length ? (
                  <>
                    <dt className="ps-label pt-0.5">{t('cast')}</dt>
                    <dd>{info.cast.join(', ')}</dd>
                  </>
                ) : null}
              </dl>

              <div className="flex flex-wrap gap-2">
                {info.trailer ? (
                  <a href={`https://www.youtube.com/watch?v=${info.trailer}`} target="_blank" rel="noopener noreferrer" className={`${GHOST} !px-3 !py-1.5 text-xs`}>
                    {t('trailer')}
                  </a>
                ) : null}
                {info.imdbId ? (
                  <a href={`https://www.imdb.com/title/${info.imdbId}/`} target="_blank" rel="noopener noreferrer" className={`${GHOST} !px-3 !py-1.5 text-xs`}>
                    imdb ↗
                  </a>
                ) : null}
              </div>
            </>
          ) : null}

          {extra}
        </div>
      </div>

      {rating ? (
        <RateDialog
          id={rating}
          preview={{ name, year: info?.year, poster: info?.poster ?? preview.poster }}
          onClose={() => setRating(null)}
          onChanged={() => void load({ id: rating })}
        />
      ) : null}
    </div>,
    document.body
  );
}

function Stat({ label, value, note, strong = false }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col rounded-block px-3 py-2 ${strong ? 'bg-ink text-surface' : 'bg-sunk'}`}>
      <span className={`ps-label ${strong ? '!text-surface/70' : ''}`}>{label}</span>
      <span className="text-xl font-bold tabular-nums">{value}</span>
      {note ? <span className={`truncate text-xs ${strong ? 'text-surface/70' : 'text-ink-muted'}`}>{note}</span> : null}
    </div>
  );
}

/**
 * Кнопка, открывающая окно фильма: оборачивает постер с названием в строке
 * профиля, поиска, у критика. Внутри — только картинка и текст, без своих
 * кнопок: кнопка в кнопке недопустима.
 */
export function TitleOpener({
  id,
  tmdb,
  preview,
  className = '',
  children
}: {
  id?: string | null;
  tmdb?: string | null;
  preview: RatePreview;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations('cinema.titleInfo');
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('open', { name: preview.name })} className={`min-w-0 text-left ${className}`}>
        {children}
      </button>
      {open ? <TitleDialog id={id} tmdb={tmdb} preview={preview} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
