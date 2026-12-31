'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { feedAction, feedNext, type FeedResult } from '@/lib/cinema/actions';
import type { Card } from '@/lib/cinema/types';
import type { View } from '@/lib/cinema/wire';
import { useCinemaTab } from './CinemaApp';
import { CARD_GAP, CARD_HEIGHT, CARD_TOP, FeedCard, type Done, type FeedVerb } from './FeedCard';
import { Trailers } from './Trailers';
import { RateDialog } from './dialogs';
import { BUTTON } from './styles';
import { Watch } from './watch';

/**
 * Лента «как тикток»: карточка на экран, прокрутка окна щёлкает по ним
 * (globals.css, `data-cinema-feed`).
 *
 * **Баллы** (1.81). Уехала карточка — `Watch` говорит, сколько на неё смотрели
 * и трогали ли, и выходит от −2 до +2 (`lib/cinema/points.ts`). Копятся по
 * `BATCH` штук и уходят на сервер, а взамен приходит очередь, посчитанная уже
 * с ними: хвост дальше двух следующих карточек меняется целиком, и лента
 * подстраивается прямо под свайпом. Две следующие не трогаем: у них уже
 * играет трейлер (`Trailers`). Страницу закрыли или свернули — остаток уходит
 * маяком (`/api/cinema/seen`).
 *
 * Действие кнопкой — сразу: «не зашло» и «мимо» меняют и следующую карточку.
 *
 * **Конца нет.** Очередь кончается, только когда сервер ответил пустой, —
 * ошибка сети это не конец, а повтор с паузой. Показанное сервер знает сам, и
 * браузер шлёт ему только очередь. Содержимое рисуется у карточек рядом с
 * экраном (`NEAR`); у остальных — пустое место той же высоты, иначе к трёхсотой
 * карточке в странице висели бы сотни постеров.
 *
 * Клавиши на компьютере: ↑↓ или j/k — листать, l — зашло, d — не зашло,
 * w — хочу глянуть, r — оценить, s — мимо.
 */

type Item = { key: string; card: Card };

/** Сколько карточек с баллами копить до запроса. */
const BATCH = 4;
/** Осталось столько — просить, даже если пачка не набралась. */
const RESERVE = 4;
/** Сколько следующих карточек новая очередь не трогает. */
const KEEP = 2;
/** Содержимое — у карточек не дальше этого от экрана: назад и вперёд. */
const NEAR = { back: 2, ahead: 3 };
/** Ближе этого тайтл не повторяется, что бы ни прислал сервер. */
const REPEAT_GAP = 12;
const RETRY_MS = [1000, 3000, 8000, 20_000];

export function Feed({ initial, attribution }: { initial: Card[]; attribution: string }) {
  const t = useTranslations('cinema.feed');
  const locale = useLocale();
  const { tab, setTab } = useCinemaTab();
  const [items, setItems] = useState<Item[]>(() => initial.map((card, k) => ({ key: `0-${k}`, card })));
  const [current, setCurrent] = useState(0);
  const [done, setDone] = useState<Record<string, Done>>({});
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [rating, setRating] = useState<{ card: Card; index: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Звук включил раз — остаётся на следующих карточках, как в тиктоке.
  const [muted, setMuted] = useState(true);
  // Пауза — у карточки на экране; уехала карточка — следующая снова играет.
  const [paused, setPaused] = useState<string | null>(null);
  const [exhausted, setExhausted] = useState(initial.length === 0);
  /** Очередь не приехала: сколько раз подряд. */
  const [misses, setMisses] = useState(0);

  const nodes = useRef(new Set<HTMLElement>());
  const observer = useRef<IntersectionObserver | null>(null);
  const watch = useRef<Watch | null>(null);
  const pending = useRef<View[]>([]);
  const judged = useRef(new Set<string>());
  const previous = useRef(0);
  const asking = useRef(false);
  const serial = useRef(1);
  const advance = useRef<number | null>(null);
  /** Куда едет прокрутка: пока едет, клавиши относятся к этой карточке, а не к уезжающей. */
  const target = useRef<{ index: number; at: number } | null>(null);
  /** Последнее состояние — для колбэков, которые не пересоздаются на каждый кадр. */
  const now = useRef({ items, current, done, busy });
  useLayoutEffect(() => {
    now.current = { items, current, done, busy };
  });

  const scrollTo = useCallback((index: number) => {
    const node = document.querySelector<HTMLElement>(index < now.current.items.length ? `[data-index="${index}"]` : '[data-feed-end]');
    if (!node) return;
    target.current = { index, at: performance.now() };
    node.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }, []);

  // Какая карточка на экране: та, что видна больше чем на шесть десятых.
  // Наблюдатель один на всю ленту: пересоздавать его на каждую очередь —
  // заново обходить сотни карточек.
  useEffect(() => {
    const clock = (watch.current ??= new Watch());
    const stop = clock.run();
    const eye = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const { index, key } = (entry.target as HTMLElement).dataset;
          if (entry.isIntersecting) {
            setCurrent(Number(index));
            if (target.current?.index === Number(index)) target.current = null;
            clock.look(key ?? null);
          } else if (now.current.items[now.current.current]?.key === key) clock.look(null);
        }
      },
      { threshold: 0.6 }
    );
    observer.current = eye;
    for (const node of nodes.current) eye.observe(node);
    return () => {
      stop();
      eye.disconnect();
      observer.current = null;
    };
  }, []);

  const attach = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    nodes.current.add(node);
    observer.current?.observe(node);
    return () => {
      nodes.current.delete(node);
      observer.current?.unobserve(node);
    };
  }, []);

  /**
   * Новая очередь — за карточкой `upto`, до неё всё остаётся. Пока ждали ответа,
   * человек мог уйти вперёд от `from` — тогда не трогаем и то, что у него на
   * экране, и следующее. Тайтл, который и так стоял впереди, остаётся той же
   * карточкой, а следующий, если он есть и в новой очереди, — следующим: у него
   * уже прогрет трейлер. Нет его там — «не зашло» задело и его.
   */
  const lay = useCallback((fresh: Card[], upto: number, from: number) => {
    const wave = serial.current++;
    const at = now.current.current;
    const cut = (at > from ? Math.max(upto, at + 1) : upto) + 1;
    setItems((prev) => {
      const kept = prev.slice(0, cut);
      const near = new Set(kept.slice(-REPEAT_GAP).map((x) => x.card.id));
      const keys = new Map(prev.slice(cut).map((x) => [x.card.id, x.key]));
      const next = fresh.filter((card) => !near.has(card.id)).map((card, k) => ({ key: keys.get(card.id) ?? `${wave}-${k}`, card }));
      const warm = next.findIndex((x) => x.key === prev[cut]?.key);
      if (warm > 0) next.unshift(...next.splice(warm, 1));
      return [...kept, ...next];
    });
    setExhausted(fresh.length === 0);
    setMisses(0);
  }, []);

  /** Отдать накопленные баллы, взять очередь, посчитанную уже с ними. */
  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    const views = pending.current.splice(0, 60);
    const at = now.current.current;
    const ahead = now.current.items.slice(at, at + KEEP + 1).map((x) => x.card.id);
    const res = await feedNext({ locale, views, ahead }).catch((): FeedResult => ({ error: 'generic' }));
    asking.current = false;
    if (res.error || !res.cards) {
      pending.current.unshift(...views);
      setMisses((n) => n + 1);
      return;
    }
    lay(res.cards, at + KEEP, at);
  }, [lay, locale]);

  // Карточка уехала — её баллы в копилку; набралась пачка или впереди мало — запрос.
  useEffect(() => {
    const before = previous.current;
    previous.current = current;
    if (current !== before) {
      const { items: all, done: said } = now.current;
      const passed = all[before];
      if (passed) {
        const first = !judged.current.has(passed.key);
        judged.current.add(passed.key);
        const points = watch.current?.take(first) ?? 0;
        // Нажал кнопку — сказано явно, баллы ни к чему.
        if (!said[passed.card.id] && (first || points > 0)) pending.current.push({ id: passed.card.id, points });
      }
      // Проскочил несколько разом — их не разглядели: показаны, но без баллов.
      for (let k = before + 1; k < current; k++) {
        const skipped = all[k];
        if (!skipped || judged.current.has(skipped.key) || said[skipped.card.id]) continue;
        judged.current.add(skipped.key);
        pending.current.push({ id: skipped.card.id, points: 0 });
      }
    }
    if (exhausted || misses > 0) return;
    if (pending.current.length >= BATCH || items.length - current <= RESERVE) void ask();
  }, [current, items.length, exhausted, misses, ask]);

  // Не приехало — ещё раз, с паузой всё длиннее, а дальше по кнопке. Конца
  // ленты из этого не делаем.
  useEffect(() => {
    if (misses === 0 || misses > RETRY_MS.length) return;
    const id = window.setTimeout(() => void ask(), RETRY_MS[misses - 1]);
    return () => window.clearTimeout(id);
  }, [misses, ask]);

  // Свернули, закрыли, ушли на другую вкладку или страницу — остаток баллов
  // маяком: обычный запрос уходящая страница обрывает.
  const farewell = useCallback(() => {
    const { items: all, current: at, done: said } = now.current;
    const card = all[at];
    if (card && !judged.current.has(card.key) && !said[card.card.id] && watch.current?.noticed()) {
      // Карточку на экране ещё не смахнули — минуса ей не положено.
      judged.current.add(card.key);
      pending.current.push({ id: card.card.id, points: Math.max(0, watch.current.take(true)) });
    }
    const views = pending.current.splice(0, 60);
    if (views.length) navigator.sendBeacon('/api/cinema/seen', new Blob([JSON.stringify({ views })], { type: 'application/json' }));
  }, []);
  useEffect(() => {
    if (tab !== 'feed') return;
    const hide = () => {
      if (document.visibilityState === 'hidden') farewell();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', farewell);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', farewell);
      farewell();
    };
  }, [tab, farewell]);

  // После действия — к следующей карточке, когда новая очередь уже легла.
  useEffect(() => {
    if (advance.current === null) return;
    const index = advance.current;
    advance.current = null;
    // Пока ждали ответа, пролистал сам — не дёргать назад.
    if (now.current.current !== index - 1) return;
    window.requestAnimationFrame(() => scrollTo(index));
  }, [items, scrollTo]);

  const act = useCallback(
    async (index: number, verb: FeedVerb | 'rate', value?: number, season?: number | null) => {
      const card = now.current.items[index]?.card;
      if (!card || now.current.busy) return;
      if (verb === 'watched' && value === undefined) {
        watch.current?.touch('window');
        setRating({ card, index });
        return;
      }
      setFailed(false);
      setBusy(card.id);
      const mark: Done = verb === 'rate' ? 'rated' : verb;
      const before = now.current.done[card.id];
      setDone((d) => ({ ...d, [card.id]: mark }));
      if (verb === 'rate' && value) setRatings((r) => ({ ...r, [card.id]: value }));
      // «Не зашло» и «мимо» меняют и следующую карточку; после остального она
      // остаётся: трейлер у неё уже прогрет.
      const upto = verb === 'dislike' || verb === 'skip' ? index : index + 1;
      const views = pending.current.splice(0, 60);
      const res = await feedAction({
        id: card.id,
        action: verb,
        rating: verb === 'rate' ? value : undefined,
        season: verb === 'rate' && season ? season : undefined,
        locale,
        views,
        ahead: now.current.items.slice(index + 1, upto + 1).map((x) => x.card.id)
      }).catch((): FeedResult => ({ error: 'generic' }));
      setBusy(null);
      if (res.error || !res.cards) {
        pending.current.unshift(...views);
        setFailed(true);
        setDone((d) => {
          const next = { ...d };
          if (before) next[card.id] = before;
          else delete next[card.id];
          return next;
        });
        return;
      }
      advance.current = index + 1;
      lay(res.cards, upto, index);
    },
    [lay, locale]
  );

  const onPause = useCallback((key: string) => {
    watch.current?.touch('pause');
    setPaused((p) => (p === key ? null : key));
  }, []);
  const onMute = useCallback(() => {
    watch.current?.touch('sound');
    setMuted((m) => !m);
  }, []);
  const onMore = useCallback(() => watch.current?.touch('more'), []);

  // Клавиши — только когда лента открыта и окно оценки закрыто.
  useEffect(() => {
    if (tab !== 'feed' || rating) return;
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const from = e.target as HTMLElement | null;
      if (from?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      const { items: all, current: at } = now.current;
      // Прокрутка ещё едет — речь о карточке, к которой она едет: иначе быстрые
      // «↓ r» открывали окно оценки предыдущей.
      const heading = target.current && performance.now() - target.current.at < 900 ? target.current.index : at;
      const verbs: Record<string, FeedVerb> = { l: 'like', d: 'dislike', w: 'want', r: 'watched', s: 'skip' };
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollTo(Math.min(heading + 1, all.length));
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollTo(Math.max(heading - 1, 0));
      } else if (e.key === ' ' || e.key === 'p') {
        // Пробел или p — пауза трейлера, как нажатие на карточку.
        e.preventDefault();
        const item = all[at];
        if (item) onPause(item.key);
      } else if (verbs[e.key]) {
        e.preventDefault();
        void act(heading, verbs[e.key]);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tab, rating, act, onPause, scrollTo]);

  // Браузер не дал включить звук без нажатия — трейлер идёт дальше без него.
  const onRefused = useCallback(() => setMuted(true), []);
  const live = items[current]?.key ?? null;
  const places = useMemo(
    () =>
      items.slice(current, current + KEEP + 1).flatMap(({ key, card }, k) =>
        card.trailers.length ? [{ key, index: current + k, id: card.id, videos: card.trailers, title: t('trailer', { name: card.name }) }] : []
      ),
    [items, current, t]
  );

  if (items.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <p className="text-lg font-semibold">{t('empty')}</p>
        <button type="button" onClick={() => setTab('import')} className={BUTTON}>
          {t('emptyAction')}
        </button>
        <p className="ps-label normal-case text-ink-faint">{attribution}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {/* Свои слои — внутри: плееры ложатся между кадром карточки и её текстом
          и не вылезают поверх вкладок и окон. */}
      <div className={`relative isolate flex flex-col ${CARD_GAP}`}>
        {items.map(({ key, card }, index) => (
          <FeedCard
            key={key}
            ref={attach}
            id={key}
            card={card}
            index={index}
            total={items.length}
            near={index >= current - NEAR.back && index <= current + NEAR.ahead}
            done={done[card.id]}
            myRating={ratings[card.id]}
            busy={busy === card.id}
            muted={muted}
            paused={paused === key}
            onPause={onPause}
            onMute={onMute}
            onMore={onMore}
            onAct={act}
          />
        ))}
        <Trailers places={places} live={live} at={current} muted={muted} paused={paused} open={tab === 'feed'} onRefused={onRefused} />
      </div>
      <div
        data-feed-end=""
        className="mx-auto flex w-full max-w-md snap-start flex-col items-center justify-center gap-4 px-6 text-center"
        style={{ minHeight: CARD_HEIGHT, scrollMarginTop: CARD_TOP }}
      >
        {exhausted ? (
          <>
            <p className="text-lg font-semibold">{t('end')}</p>
            <button type="button" onClick={() => setTab('import')} className={BUTTON}>
              {t('emptyAction')}
            </button>
          </>
        ) : misses > 0 ? (
          <>
            <p role="status" className="text-lg font-semibold">
              {t('trouble')}
            </p>
            <button type="button" onClick={() => void ask()} className={BUTTON}>
              {t('retry')}
            </button>
          </>
        ) : (
          <p className="ps-label animate-pulse">{t('loading')}</p>
        )}
        <p className="ps-label hidden normal-case sm:block">{t('keys')}</p>
        <p className="ps-label normal-case text-ink-faint">{attribution}</p>
      </div>

      {failed ? (
        <p role="status" className="fixed inset-x-0 top-[calc(var(--cinema-top,69px)+var(--cinema-tabs,52px)+0.75rem)] z-30 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm font-semibold text-surface">
          {t('failed')}
        </p>
      ) : null}

      {rating ? (
        <RateDialog
          id={rating.card.id}
          preview={{ name: rating.card.name, year: rating.card.year, poster: rating.card.poster }}
          onClose={() => setRating(null)}
          onChanged={(state) => {
            // Сняли оценку или «смотрел» поверх оценки — карточка снова без отметки.
            const id = rating.card.id;
            setRatings((r) => {
              const next = { ...r };
              if (state.rating !== null) next[id] = Math.round(state.rating);
              else delete next[id];
              return next;
            });
            setDone((d) => {
              const next = { ...d };
              if (state.rating !== null) next[id] = 'rated';
              else if (state.watched) next[id] = 'watched';
              else delete next[id];
              return next;
            });
          }}
          onRate={(n, season) => {
            const { index } = rating;
            setRating(null);
            void act(index, 'rate', n, season);
          }}
          onWatched={() => {
            const { index } = rating;
            setRating(null);
            void act(index, 'watched', 0);
          }}
        />
      ) : null}
    </div>
  );
}
