'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { feedAction, feedMore, type FeedResult } from '@/lib/cinema/actions';
import type { Card } from '@/lib/cinema/types';
import { useCinemaTab } from './CinemaApp';
import { FeedCard, type Done, type FeedVerb } from './FeedCard';
import { RateDialog } from './RateDialog';
import { BUTTON } from './styles';

/**
 * Лента «как тикток», пока без видео: карточка на экран, прокрутка окна
 * щёлкает по ним (globals.css, `data-cinema-feed`).
 *
 * Каждое действие уходит на сервер и возвращает новую очередь, посчитанную уже
 * с ним: «не зашло» — и следующая карточка не про то же; хвост ленты
 * заменяется, показанное выше остаётся. Пролистал мимо без действия —
 * «показано»: такое лента ещё вернёт, но не скоро. «Мимо» — не показывать
 * три недели.
 *
 * Клавиши на компьютере: ↑↓ или j/k — листать, l — зашло, d — не зашло,
 * w — хочу глянуть, r — оценить, s — мимо.
 */
export function Feed({ initial, attribution }: { initial: Card[]; attribution: string }) {
  const t = useTranslations('cinema.feed');
  const locale = useLocale();
  const { tab, setTab } = useCinemaTab();
  const [cards, setCards] = useState(initial);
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
  const nodes = useRef(new Map<string, HTMLElement>());
  /** Что уже было на экране в этот заход — сервер такое не повторит. */
  const shown = useRef(new Set<string>(initial.slice(0, 1).map((c) => c.id)));
  const advance = useRef<number | null>(null);
  const loading = useRef(false);
  const previous = useRef(0);

  const scrollTo = useCallback((index: number) => {
    const id = cards[index]?.id;
    const node = id ? nodes.current.get(id) : document.querySelector<HTMLElement>('[data-feed-end]');
    node?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }, [cards]);

  // Какая карточка на экране: та, что видна больше чем на шесть десятых.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = Number((entry.target as HTMLElement).dataset.index);
          if (Number.isInteger(index)) setCurrent(index);
        }
      },
      { threshold: 0.6 }
    );
    for (const node of nodes.current.values()) observer.observe(node);
    return () => observer.disconnect();
  }, [cards]);

  // Пролистал вниз без действия — «показано», тихо, без новой очереди.
  useEffect(() => {
    const before = previous.current;
    previous.current = current;
    const card = cards[current];
    if (card) shown.current.add(card.id);
    if (current <= before) return;
    for (let k = before; k < current; k++) {
      const passed = cards[k];
      if (passed && !done[passed.id]) {
        void feedAction({ id: passed.id, action: 'shown', locale, shown: [...shown.current], more: false });
      }
    }
  }, [current, cards, done, locale]);

  // Очередь кончается — подгрузить ещё.
  useEffect(() => {
    if (exhausted || loading.current || cards.length - current > 3) return;
    loading.current = true;
    void feedMore({ locale, shown: [...shown.current, ...cards.map((c) => c.id)] }).then((res) => {
      loading.current = false;
      const fresh = (res.cards ?? []).filter((c) => !cards.some((x) => x.id === c.id));
      if (fresh.length === 0) setExhausted(true);
      else setCards((prev) => [...prev, ...fresh.filter((c) => !prev.some((x) => x.id === c.id))]);
    });
  }, [current, cards, exhausted, locale]);

  // После действия — к следующей карточке, когда новая очередь уже легла.
  useEffect(() => {
    if (advance.current === null) return;
    const index = advance.current;
    advance.current = null;
    window.requestAnimationFrame(() => scrollTo(index));
  }, [cards, scrollTo]);

  const act = useCallback(
    async (index: number, verb: FeedVerb | 'rate', value?: number, season?: number | null) => {
      const card = cards[index];
      if (!card || busy) return;
      if (verb === 'watched' && value === undefined) {
        setRating({ card, index });
        return;
      }
      setFailed(false);
      setBusy(card.id);
      const mark: Done = verb === 'rate' ? 'rated' : verb;
      const before = done[card.id];
      setDone((d) => ({ ...d, [card.id]: mark }));
      if (verb === 'rate' && value) setRatings((r) => ({ ...r, [card.id]: value }));
      shown.current.add(card.id);
      const head = cards.slice(0, index + 1).map((c) => c.id);
      const res = await feedAction({
        id: card.id,
        action: verb === 'rate' ? 'rate' : verb,
        rating: verb === 'rate' ? value : undefined,
        season: verb === 'rate' && season ? season : undefined,
        locale,
        shown: [...new Set([...shown.current, ...head])],
        more: true
      }).catch((): FeedResult => ({ error: 'generic' }));
      setBusy(null);
      if (res.error) {
        setFailed(true);
        setDone((d) => {
          const next = { ...d };
          if (before) next[card.id] = before;
          else delete next[card.id];
          return next;
        });
        return;
      }
      const fresh = res.cards ?? [];
      setExhausted(fresh.length === 0);
      advance.current = index + 1;
      setCards((prev) => {
        const kept = prev.slice(0, index + 1);
        const seen = new Set(kept.map((c) => c.id));
        return [...kept, ...fresh.filter((c) => !seen.has(c.id))];
      });
    },
    [cards, busy, done, locale]
  );

  // Клавиши — только когда лента открыта и окно оценки закрыто.
  useEffect(() => {
    if (tab !== 'feed' || rating) return;
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      const verbs: Record<string, FeedVerb> = { l: 'like', d: 'dislike', w: 'want', r: 'watched', s: 'skip' };
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollTo(Math.min(current + 1, cards.length));
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollTo(Math.max(current - 1, 0));
      } else if (e.key === ' ' || e.key === 'p') {
        // Пробел или p — пауза трейлера, как нажатие на карточку.
        e.preventDefault();
        const id = cards[current]?.id;
        if (id) setPaused((p) => (p === id ? null : id));
      } else if (verbs[e.key]) {
        e.preventDefault();
        void act(current, verbs[e.key]);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tab, rating, current, cards, act, scrollTo]);

  if (cards.length === 0) {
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
      {cards.map((card, index) => (
        <FeedCard
          key={card.id}
          ref={(node) => {
            if (node) {
              node.dataset.index = String(index);
              nodes.current.set(card.id, node);
            } else nodes.current.delete(card.id);
          }}
          card={card}
          index={index}
          total={cards.length}
          done={done[card.id]}
          myRating={ratings[card.id]}
          busy={busy === card.id}
          active={index === current}
          muted={muted}
          paused={paused === card.id}
          onPause={() => setPaused((p) => (p === card.id ? null : card.id))}
          onMute={() => setMuted((m) => !m)}
          onAct={(verb) => void act(index, verb)}
        />
      ))}
      <div
        data-feed-end=""
        className="mx-auto flex w-full max-w-md snap-start flex-col items-center justify-center gap-4 px-6 text-center"
        style={{
          minHeight: 'calc(100dvh - var(--cinema-top, 69px) - var(--cinema-tabs, 52px))',
          scrollMarginTop: 'calc(var(--cinema-top, 69px) + var(--cinema-tabs, 52px))'
        }}
      >
        {exhausted ? (
          <>
            <p className="text-lg font-semibold">{t('end')}</p>
            <button type="button" onClick={() => setTab('import')} className={BUTTON}>
              {t('emptyAction')}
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
