'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';

import { rateState, rateTitle } from '@/lib/cinema/actions';
import { posterUrl } from '@/lib/cinema/poster';
import type { RateState } from '@/lib/cinema/types';
import { RatingPug } from './RatingPug';
import { RatingScale } from './RatingScale';
import { BUTTON, GHOST } from './styles';

/** Что окно знает о тайтле до ответа сервера — чтобы не открываться пустым. */
export type RatePreview = { name: string; year?: number | null; poster?: string | null };

/**
 * Окно оценки, как на IMDb, только с мопсом: открывается откуда угодно по
 * одному id — из ленты, профиля, поиска, советов критика — и само спрашивает,
 * что у человека уже стоит. Показывает текущую оценку, даёт переоценить,
 * снять, отметить «смотрел без оценки»; у сериала — весь сериал или сезон
 * (общая оценка — среднее по сезонам, `rateSeasonFor`).
 *
 * Над шкалой — живой мопс (`RatingPug`): следит за шагом под мышью или
 * пальцем. **Оценка — только по подтверждению**: нажатие на шаг (или цифра
 * на клавиатуре) её выбирает, мопс замирает на этой гримасе, а пишется она
 * кнопкой «поставить N» или Enter. Так просил NellleT: промахнулся пальцем —
 * ничего не записалось. Фильм или весь сериал — после записи окно
 * закрывается; оценки сезонов ставятся подряд, окно остаётся.
 *
 * Лента пишет сама (`onRate`, `onWatched`): у неё действие и новая очередь —
 * одной ходкой. Остальные места — через `rateTitle` здесь же.
 *
 * Портал на `document.body` (у карточек с `transform` `fixed` стал бы
 * относительным карточке), прокрутка заперта на `<html>` — на body липкая
 * шапка перестала бы липнуть.
 */
export function RateDialog({
  id,
  preview,
  onClose,
  onRate,
  onWatched,
  onChanged
}: {
  id: string;
  preview?: RatePreview;
  onClose: () => void;
  onRate?: (n: number, season: number | null) => void;
  onWatched?: () => void;
  onChanged?: (state: RateState) => void;
}) {
  const t = useTranslations('cinema.rate');
  const tp = useTranslations('cinema.profile');
  const types = useTranslations('cinema.types');
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<RateState | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  /** Выбранная, но ещё не поставленная оценка: пишется только кнопкой «поставить». */
  const [chosen, setChosen] = useState<number | null>(null);
  /** Поставленная: мопс держит гримасу, пока окно закрывается. */
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const panel = useRef<HTMLDivElement | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    void rateState({ id, locale })
      .catch(() => ({ error: 'generic' }) as { error: string; state?: RateState })
      .then((res) => {
        if (!alive) return;
        if (res.state) setState(res.state);
        else setError(res.error ?? 'generic');
      });
    return () => {
      alive = false;
    };
  }, [id, locale]);

  // Прокрутка под окном — на <html>; фокус — в окно и обратно, откуда пришёл.
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    const opener = document.activeElement as HTMLElement | null;
    html.style.overflow = 'hidden';
    panel.current?.focus();
    return () => {
      html.style.overflow = before;
      if (timer.current) window.clearTimeout(timer.current);
      opener?.focus?.();
    };
  }, []);

  const count = state ? (state.seasons === null ? 0 : state.seasons > 0 ? Math.min(state.seasons, 30) : 8) : 0;
  const now = season !== null ? (state?.seasonRatings[season] ?? null) : (state?.rating ?? null);
  const rated = Object.keys(state?.seasonRatings ?? {}).length;
  const beat = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 250 : 500);
  // Выбрали то, что и так стоит, — подтверждать нечего.
  const pending = chosen !== null && chosen !== now ? chosen : null;

  const confirm = useCallback(
    async (n: number) => {
      if (busy || picked !== null) return;
      setError(null);
      setPicked(n);
      setChosen(null);
      if (onRate) {
        // Лента пишет сама и листает дальше.
        onRate(n, season);
        return;
      }
      setBusy(true);
      const res = await rateTitle({ id, locale, action: 'rate', rating: n, season: season ?? undefined }).catch(() => ({ error: 'generic' }) as { error: string; state?: RateState });
      setBusy(false);
      if (!res.state) {
        setPicked(null);
        setChosen(n);
        setError(res.error ?? 'generic');
        return;
      }
      setState(res.state);
      setSaved(true);
      onChanged?.(res.state);
      router.refresh();
      if (season === null) timer.current = window.setTimeout(onClose, beat());
      else setPicked(null);
    },
    [busy, picked, onRate, season, id, locale, onChanged, router, onClose]
  );

  const change = async (action: 'watched' | 'clear') => {
    if (busy) return;
    // В ленте «смотрел» без оценки пишет сама лента; поверх оценки — здесь: снять оценку, не просмотр.
    if (action === 'watched' && onWatched && state?.rating == null) {
      onWatched();
      return;
    }
    setBusy(true);
    setError(null);
    const res = await rateTitle({ id, locale, action }).catch(() => ({ error: 'generic' }) as { error: string; state?: RateState });
    setBusy(false);
    if (!res.state) {
      setError(res.error ?? 'generic');
      return;
    }
    setState(res.state);
    setSeason(null);
    setChosen(null);
    setSaved(true);
    onChanged?.(res.state);
    router.refresh();
    if (action === 'watched') timer.current = window.setTimeout(onClose, beat());
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (!state || busy || picked !== null) return;
      const n = e.key === '0' ? 10 : Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= 10) {
        // Цифра только выбирает; ставит Enter или кнопка.
        e.preventDefault();
        setChosen(n);
        setSaved(false);
        return;
      }
      // Enter на кнопке нажимает её саму — подтверждаем, только когда фокус не на кнопке.
      if (e.key === 'Enter' && pending !== null && !(e.target as HTMLElement | null)?.closest('button')) {
        e.preventDefault();
        void confirm(pending);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, confirm, state, busy, picked, pending]);

  const name = state?.name ?? preview?.name ?? '';
  const year = state?.year ?? preview?.year ?? null;
  const poster = posterUrl(state?.poster ?? preview?.poster, 'w154');
  const face = hover ?? picked ?? chosen ?? (now !== null ? Math.round(now) : null);
  const decimal = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

  let status: string;
  if (!state) status = error ? '' : t('loading');
  else if (pending !== null) status = now !== null ? t('change', { from: decimal(now), to: pending }) : t('chosen', { n: pending });
  else if (season !== null) status = now !== null ? t('seasonNow', { n: season, rating: decimal(now) }) : t('seasonNone', { n: season });
  else if (state.rating !== null) status = [t('now', { rating: decimal(state.rating) }), rated ? tp('bySeasons', { n: rated }) : null].filter(Boolean).join(' · ');
  else if (state.watched) status = t('nowWatched');
  else if (state.want) status = t('nowWant');
  else status = t('nowNone');

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={`rate-${id}`} className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <button type="button" tabIndex={-1} aria-label={t('close')} onClick={onClose} className="absolute inset-0 cursor-default bg-ink/50" />
      <div
        ref={panel}
        tabIndex={-1}
        className="relative flex max-h-[94dvh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-block border-2 border-rule bg-surface p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] outline-none sm:rounded-block sm:p-5"
      >
        <div className="flex items-start gap-3">
          {poster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={poster} alt="" className="h-16 w-11 shrink-0 rounded-[6px] bg-sunk object-cover" />
          ) : (
            <span aria-hidden="true" className="flex h-16 w-11 shrink-0 items-end overflow-hidden rounded-[6px] bg-ink p-1 text-[0.5rem] font-bold lowercase leading-tight text-surface">
              {name}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="ps-label">{t('title')}</p>
            <p id={`rate-${id}`} className="line-clamp-2 text-lg font-bold leading-tight">
              {name}
            </p>
            <p className="text-sm text-ink-muted">{[year, state ? types(state.type) : null].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('close')} className="ps-press -mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl leading-none text-ink-muted hover:bg-sunk">
            ×
          </button>
        </div>

        <div className="flex flex-col items-center">
          <RatingPug rating={face} className="h-36 w-36 sm:h-40 sm:w-40" />
          <p aria-live="polite" className="min-h-[1.5rem] text-center text-base font-semibold lowercase">
            {face !== null ? t(`says.s${face}`) : t('saysNone')}
          </p>
          <p className="min-h-[1.25rem] text-center text-sm text-ink-muted">{saved && !busy && picked === null && !error ? `${t('saved')} · ${status}` : status}</p>
        </div>

        {count ? (
          <div data-no-swipe="" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {[null, ...Array.from({ length: count }, (_, k) => k + 1)].map((s) => {
              const r = s !== null ? state?.seasonRatings[s] : undefined;
              return (
                <button
                  key={s ?? 'all'}
                  type="button"
                  aria-pressed={season === s}
                  onClick={() => {
                    setSeason(s);
                    setChosen(null);
                    setSaved(false);
                  }}
                  className={`ps-press shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold lowercase ${season === s ? 'bg-ink text-surface' : 'bg-sunk text-ink hover:bg-rule-soft'}`}
                >
                  {s === null ? t('whole') : t('season', { n: s })}
                  {r !== undefined ? <span className={`ml-1.5 tabular-nums ${season === s ? 'text-surface/70' : 'text-ink-muted'}`}>{r}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
        {count && season !== null ? <p className="-mt-1 text-sm text-ink-muted">{t('seasonHint')}</p> : null}

        <RatingScale
          value={picked ?? chosen ?? now}
          current={now}
          preview={hover}
          disabled={!state}
          frozen={busy || picked !== null}
          onPreview={setHover}
          onPick={(n) => {
            setChosen(n);
            setSaved(false);
            setError(null);
          }}
        />

        {error ? <p className="text-sm font-semibold text-loss">{t.has(`errors.${error}`) ? t(`errors.${error}`) : t('errors.generic')}</p> : null}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {state && season === null && (state.rating !== null || !state.watched) ? (
            <button type="button" disabled={busy} onClick={() => void change('watched')} className={GHOST}>
              {t('watchedOnly')}
            </button>
          ) : null}
          {state && season === null && (state.rating !== null || state.watched) ? (
            <button type="button" disabled={busy} onClick={() => void change('clear')} className={GHOST}>
              {state.rating !== null ? t('clear') : t('unwatch')}
            </button>
          ) : null}
          {pending !== null ? (
            <button type="button" disabled={busy} onClick={() => void confirm(pending)} className={`${BUTTON} ml-auto`}>
              {busy ? t('saving') : season !== null ? t('confirmSeason', { n: pending, season }) : t('confirm', { n: pending })}
            </button>
          ) : (
            <button type="button" onClick={onClose} className={`${BUTTON} ml-auto`}>
              {saved ? t('done') : t('cancel')}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
