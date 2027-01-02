'use client';

import { memo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { EyeIcon, HeartIcon, NopeIcon, SaveIcon, DownIcon } from '@/components/Icons';
import { posterUrl } from '@/lib/cinema/poster';
import type { Card, CardReason } from '@/lib/cinema/types';

export type FeedVerb = 'like' | 'dislike' | 'watched' | 'want' | 'skip';
export type Done = FeedVerb | 'rated';

/** Карточка — ровно экран под шапкой и вкладками; их высоты меряет `CinemaApp`. */
export const CARD_TOP = 'calc(var(--cinema-top, 69px) + var(--cinema-tabs, 52px))';
export const CARD_HEIGHT = 'calc(100dvh - var(--cinema-top, 69px) - var(--cinema-tabs, 52px))';
/**
 * Ширина карточки. На большом экране — всё окно, но не шире киношных 2,39 : 1:
 * на сверхшироком мониторе от трейлера осталась бы полоса. Те же рамки у
 * плееров, что лежат поверх карточек (`Trailers`).
 */
export const CARD_FRAME = 'mx-auto w-full max-w-[40rem] overflow-hidden sm:rounded-block lg:max-w-[calc((100dvh-var(--cinema-top,69px)-var(--cinema-tabs,52px))*2.39)] lg:rounded-none';
/** Воздух между карточками — переменной: по ней же считается место плеера. */
export const CARD_GAP = '[--card-gap:0rem] sm:[--card-gap:1.5rem] lg:[--card-gap:0rem]';

/**
 * Карточка ленты на весь экран: постер, название, год, жанры, режиссёр,
 * пара строк описания, оценки троих и рейт подшара, строка «почему тебе это».
 * Справа — действия столбиком, как в тиктоке; ниже них угол мопса.
 *
 * На большом экране — во всю ширину окна (NellleT, 31 декабря 2026: на 27″
 * карточка в 1152 px смотрелась вырезанным квадратом), на телефоне — как была.
 *
 * Далеко от экрана (`near` — нет) остаётся пустое место той же высоты: лента
 * бесконечная, и держать содержимое всех пройденных карточек нельзя, а убрать
 * их самих — уедет прокрутка.
 *
 * Постера нет (TMDB ещё не дотянут) — обложка из названия крупными буквами.
 */
export const FeedCard = memo(function FeedCard({
  ref,
  id,
  card,
  index,
  total,
  near,
  done,
  myRating,
  busy,
  muted,
  paused,
  onMute,
  onPause,
  onMore,
  onAct
}: {
  ref: React.Ref<HTMLElement>;
  /** Ключ места в ленте: один тайтл может встретиться в ней дважды. */
  id: string;
  card: Card;
  index: number;
  total: number;
  near: boolean;
  done?: Done;
  myRating?: number;
  busy: boolean;
  muted: boolean;
  /** Трейлер на паузе — нажатием на карточку. */
  paused: boolean;
  onMute: () => void;
  onPause: (id: string) => void;
  onMore: () => void;
  onAct: (index: number, verb: FeedVerb) => void;
}) {
  const t = useTranslations('cinema');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const shell = {
    ref,
    'data-card': card.id,
    'data-key': id,
    'data-index': index,
    className: `relative my-[calc(var(--card-gap)/2)] snap-start snap-always bg-ink text-surface ${CARD_FRAME}`,
    style: { height: CARD_HEIGHT, scrollMarginTop: CARD_TOP }
  };
  if (!near) return <article {...shell} aria-hidden="true" />;

  const poster = posterUrl(card.poster, 'w500');
  const backdrop = posterUrl(card.backdrop, 'w1280');
  const number = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

  const meta = [
    t(`types.${card.type}`),
    card.year ? String(card.year) : null,
    card.seasons ? t('feed.seasons', { n: card.seasons }) : card.runtime ? t('feed.minutes', { n: card.runtime }) : null
  ].filter(Boolean);

  return (
    <article
      {...shell}
      // Кадр фильма тёмный всегда, подписи на нём светлые — и ночью тоже.
      data-day=""
      aria-label={t('feed.card', { n: index + 1, total })}
      // Нажатие на карточку (мимо кнопок и ссылок) — пауза трейлера, как в тиктоке.
      onClick={(e) => {
        if (!card.trailers.length || (e.target as HTMLElement).closest('button, a, input, [data-no-pause]')) return;
        onPause(id);
      }}
    >
      {/* Под трейлером: на большом экране широкий кадр, на телефоне постер. */}
      {backdrop ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={backdrop} alt="" loading={index < 2 ? 'eager' : 'lazy'} decoding="async" draggable={false} className="absolute inset-0 hidden h-full w-full select-none object-cover lg:block" />
      ) : null}
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={poster}
          srcSet={`${posterUrl(card.poster, 'w342')} 342w, ${poster} 500w, ${posterUrl(card.poster, 'w780')} 780w`}
          sizes="(min-width: 640px) 40rem, 100vw"
          alt=""
          loading={index < 2 ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          className={`absolute inset-0 h-full w-full select-none object-cover ${backdrop ? 'lg:hidden' : ''}`}
        />
      ) : (
        <p aria-hidden="true" className="absolute inset-x-4 top-6 line-clamp-4 break-words text-[clamp(3rem,16vw,6rem)] font-bold lowercase leading-[0.9] tracking-tight text-surface/10">
          {card.name}
        </p>
      )}
      {/* Здесь, между кадром и затемнением, лежит плеер: `Trailers`, z-[1]. */}
      {/* Свой знак паузы вместо кнопок YouTube: две полосы по центру. */}
      {paused && card.trailers.length ? (
        <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[38%] z-[5] flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-2 rounded-full bg-ink/55">
          <span className="h-6 w-1.5 rounded-full bg-surface" />
          <span className="h-6 w-1.5 rounded-full bg-surface" />
        </span>
      ) : null}
      {card.trailers.length ? (
        <button
          type="button"
          data-no-swipe=""
          onClick={onMute}
          aria-pressed={!muted}
          aria-label={muted ? t('feed.soundOnLabel') : t('feed.soundOffLabel')}
          className="ps-press absolute right-3 top-3 z-10 rounded-full bg-ink/55 px-3 py-1.5 text-xs font-semibold lowercase text-surface hover:bg-ink/75"
        >
          {muted ? t('feed.soundOn') : t('feed.soundOff')}
        </button>
      ) : null}
      {/* Затемнение — чтобы буквы читались на любом кадре. Градиент, не тень. На
          телефоне и планшете — снизу во всю ширину; на большом экране — из угла с
          текстом и узкой полосой под кнопками, а середина кадра остаётся чистой.
          Плотность подобрана на белом кадре: он у трейлеров бывает. А чёрное
          (`--shade`) — чтобы на чёрном кадре не проступало пятно. */}
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-ink from-10% via-ink/80 via-45% to-ink/0 to-80% xl:hidden" />
      <div
        className="pointer-events-none absolute inset-0 z-[2] hidden xl:block"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 82% 108% at 0% 100%, rgb(var(--shade) / 0.86) 0%, rgb(var(--shade) / 0.8) 36%, rgb(var(--shade) / 0.66) 62%, rgb(var(--shade) / 0) 100%), linear-gradient(to left, rgb(var(--shade) / 0.74) 0, rgb(var(--shade) / 0.63) 5rem, rgb(var(--shade) / 0) 14rem)'
        }}
      />

      <div className="absolute inset-x-0 bottom-0 z-[3] flex flex-col gap-2 p-4 pb-6 pr-[4.75rem] sm:p-6 sm:pr-24 lg:max-w-[min(46rem,46%)] lg:gap-3 lg:p-10 lg:pr-0 2xl:max-w-[min(56rem,42%)] 2xl:p-14 2xl:pr-0">
        <p className="ps-label text-surface/70">
          {card.explore ? <span className="mr-2 rounded-full bg-surface/15 px-2 py-0.5 text-surface">{t('feed.explore')}</span> : null}
          {meta.join(' · ')}
        </p>
        <h2 className="line-clamp-3 text-[clamp(1.75rem,7.5vw,2.5rem)] font-bold leading-[1.02] tracking-tight lg:text-[clamp(2.5rem,3vw,4.25rem)]">{card.name}</h2>
        {card.original ? <p className="-mt-1 truncate text-sm text-surface/55">{card.original}</p> : null}

        {/* Рейт подшара — сразу под названием: это то, ради чего лента своя. */}
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
          {card.podshar.avg !== null ? (
            <span className="flex items-baseline gap-1.5">
              <span className="ps-label text-surface/60">{t('feed.podshar')}</span>
              <span className="text-xl font-bold tabular-nums">{number(card.podshar.avg)}</span>
              <span className="text-surface/70">{card.podshar.votes.map((v) => `${v.name.toLowerCase()} ${Number.isInteger(v.rating) ? v.rating : number(v.rating)}`).join(' · ')}</span>
            </span>
          ) : (
            <span className="text-surface/60">{t('feed.podsharNone')}</span>
          )}
          {card.imdb ? (
            <span className="tabular-nums text-surface/70">
              imdb <span className="font-semibold text-surface">{number(card.imdb.rating)}</span>
            </span>
          ) : card.tmdb ? (
            <span className="tabular-nums text-surface/70">
              tmdb <span className="font-semibold text-surface">{number(card.tmdb)}</span>
            </span>
          ) : null}
        </p>

        {/* Про что это — в пару слов, прямо под рейтом: первая фраза описания.
            Нажал — целиком. Описания приходят из TMDB. */}
        {card.overview ? (
          <button
            type="button"
            data-no-swipe=""
            onClick={() => {
              if (!open) onMore();
              setOpen(!open);
            }}
            aria-expanded={open}
            className={`-mt-0.5 text-left text-sm leading-snug text-surface/85 2xl:text-base ${open ? '' : 'line-clamp-2'}`}
          >
            {open ? card.overview : firstSentence(card.overview)}
          </button>
        ) : null}

        {card.genres.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {card.genres.map((g) => (
              <li key={g} className="rounded-full bg-surface/15 px-2.5 py-0.5 text-xs font-semibold lowercase">
                {t(`genres.${g}`)}
              </li>
            ))}
          </ul>
        ) : null}

        {card.directors.length || card.cast.length ? (
          <p className="line-clamp-2 text-sm text-surface/80">
            {card.directors.length ? t(card.kind === 'series' || card.kind === 'mini' ? 'feed.created' : 'feed.directed', { names: card.directors.join(', ') }) : null}
            {card.directors.length && card.cast.length ? ' · ' : null}
            {card.cast.length ? t('feed.starring', { names: card.cast.join(', ') }) : null}
          </p>
        ) : null}

        <div className="flex flex-col gap-1">
          <p className="sr-only">{t('feed.why')}</p>
          {card.reasons.map((r, k) => (
            <p key={k} className="flex items-start gap-2 text-sm font-semibold leading-snug">
              <span aria-hidden="true" className="mt-[0.4rem] h-1.5 w-1.5 shrink-0 rounded-full bg-reactor" />
              <Reason reason={r} />
            </p>
          ))}
        </div>
      </div>

      <Actions done={done} myRating={myRating} busy={busy} onAct={(verb) => onAct(index, verb)} />
    </article>
  );
});

function Actions({ done, myRating, busy, onAct }: { done?: Done; myRating?: number; busy: boolean; onAct: (verb: FeedVerb) => void }) {
  const t = useTranslations('cinema.feed');
  const items: { verb: FeedVerb; icon: React.ReactNode; on: boolean }[] = [
    { verb: 'like', icon: <HeartIcon className="h-6 w-6" />, on: done === 'like' },
    { verb: 'dislike', icon: <NopeIcon className="h-6 w-6" />, on: done === 'dislike' },
    { verb: 'watched', icon: myRating ? <span className="text-lg font-bold tabular-nums">{myRating}</span> : <EyeIcon className="h-6 w-6" />, on: done === 'rated' || done === 'watched' },
    { verb: 'want', icon: <SaveIcon className="h-6 w-6" />, on: done === 'want' },
    { verb: 'skip', icon: <DownIcon className="h-6 w-6" />, on: done === 'skip' }
  ];
  return (
    <div data-no-swipe="" className="absolute bottom-[5.5rem] right-2 z-[3] flex flex-col items-center gap-2.5 sm:bottom-24 sm:right-4">
      {items.map(({ verb, icon, on }) => (
        <button
          key={verb}
          type="button"
          disabled={busy}
          aria-pressed={on}
          aria-label={t(`${verb}Label`)}
          onClick={() => onAct(verb)}
          className="group flex w-14 flex-col items-center gap-1 disabled:opacity-60"
        >
          <span
            className={`ps-press grid h-12 w-12 place-items-center rounded-full transition-colors ${
              on ? (verb === 'dislike' ? 'bg-surface text-ink' : 'bg-reactor text-surface') : 'bg-ink/55 text-surface group-hover:bg-ink/75'
            }`}
          >
            {icon}
          </span>
          <span className="text-[0.6875rem] font-semibold lowercase leading-none text-surface/90">{t(verb)}</span>
        </button>
      ))}
    </div>
  );
}

function Reason({ reason }: { reason: CardReason }) {
  const t = useTranslations('cinema');
  const locale = useLocale();
  switch (reason.kind) {
    case 'friend':
      return <>{reason.rating !== null ? t('reasons.friend', { name: reason.name.toLowerCase(), rating: reason.rating }) : reason.want ? t('reasons.friendWant', { name: reason.name.toLowerCase() }) : t('reasons.friendLike', { name: reason.name.toLowerCase() })}</>;
    case 'anchor':
      return <>{t('reasons.anchor', { title: reason.title })}</>;
    case 'audience':
      return <>{t('reasons.audience', { title: reason.title })}</>;
    case 'person':
      return <>{t(`reasons.${reason.role}`, { name: reason.name })}</>;
    case 'genre':
      return <>{t('reasons.genre', { genre: genreLabel(t, reason.genre) })}</>;
    case 'keyword':
      return <>{t('reasons.keyword', { word: reason.word })}</>;
    case 'country':
      return <>{t('reasons.country', { country: display(locale, 'region', reason.code) })}</>;
    case 'language':
      return <>{t('reasons.language', { language: display(locale, 'language', reason.code) })}</>;
    case 'decade':
      return <>{t('reasons.decade', { decade: reason.decade })}</>;
    case 'type':
      return <>{t('reasons.type', { type: t(`types.${reason.type}`) })}</>;
    case 'quality':
      return <>{t('reasons.quality', { source: reason.source, rating: reason.rating.toLocaleString(locale, { maximumFractionDigits: 1 }), votes: reason.votes })}</>;
    case 'explore':
      return <>{t('reasons.explore', { genre: genreLabel(t, reason.genre) })}</>;
    case 'start':
      return <>{t('reasons.start')}</>;
  }
}

function genreLabel(t: ReturnType<typeof useTranslations<'cinema'>>, genre: string): string {
  return t.has(`genres.${genre}`) ? t(`genres.${genre}`) : genre;
}

/** Страна и язык словами на языке страницы — их знает сам браузер. */
export function display(locale: string, type: 'region' | 'language', code: string): string {
  try {
    return (new Intl.DisplayNames([locale], { type }).of(code) ?? code).toLowerCase();
  } catch {
    return code;
  }
}

/** Первая фраза описания — «про что это» в пару слов. Длинная — обрезается по слову. */
export function firstSentence(text: string): string {
  const first = text.match(/^.+?[.!?…](?=\s|$)/u)?.[0] ?? text;
  if (first.length <= 160) return first;
  return `${first.slice(0, 157).replace(/\s+\S*$/u, '')}…`;
}
