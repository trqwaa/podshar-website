'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { trailerBroken } from '@/lib/cinema/actions';
import { CARD_FRAME, CARD_HEIGHT } from './FeedCard';
import { Player, type Place } from './player';

/**
 * Трейлеры ленты — как в тиктоке: видео во всю карточку, обрезано по центру,
 * без звука, по кругу. Плеер — YouTube без кук (`youtube-nocookie.com`): видео
 * лежит у YouTube, в базе только ключи. Это единственное осознанное исключение
 * из «браузер в чужие CDN не ходит» (`frame-src` в next.config.mjs): гнать
 * видео через наш сервер — гигабайты трафика Vercel.
 *
 * **Плееров три на всю ленту** (1.81): у карточки на экране и у двух следующих.
 * Раньше плеер создавался на карточке заново, и трейлер появлялся через четыре
 * секунды после каждого свайпа: загрузка и накладка YouTube (`player.ts`).
 * Теперь следующие переживают и то и другое заранее и выезжают уже играющими.
 * Два, а не один: на карточку смотрят секунды три, и одному следующему этого
 * не хватает. Трафика не больше: каждый ролик, как и раньше, грузится один
 * раз, только раньше.
 *
 * Плееры лежат не внутри карточек, а рядом, поверх кадра и под текстом
 * (`z-[1]`): перенести `iframe` в другой родитель — значит загрузить его
 * заново, а переставить по высоте можно сколько угодно. Пока накладка не ушла,
 * следующий ждёт невидимкой **на текущей карточке**, а не на своей: под
 * сгибом браузер тормозит чужим кадрам часы, и накладка держалась пять секунд
 * вместо четырёх. Ушла — плеер переезжает на своё место.
 *
 * **Не показываем, пока видео не пошло на деле** — по событию плеера, а не по
 * таймеру. Правообладатель может запретить ролик на чужих сайтах или в
 * Швейцарии, и узнать это можно только попыткой: на ошибке берётся следующий
 * ключ, а битый вычёркивается на сервере (`trailerBroken`), чтобы его не
 * грузили остальные. Не сыграл ни один — остаётся кадр или постер.
 *
 * Без видео — при `prefers-reduced-motion` и в режиме экономии трафика; на
 * медленной связи — без следующих. Ушли из ленты или свернули страницу —
 * плееры молчат, а через `SLEEP_MS` снимаются совсем.
 */

/** Уехавшая карточка доигрывает, пока не скроется, — потом её плеер уходит вперёд. */
const LINGER_MS = 350;
/** Трейлер на экране так и не пошёл — следующие всё равно пора греть. */
const WARM_MS = 1500;
const SLEEP_MS = 20_000;

type Connection = { saveData?: boolean; effectiveType?: string };
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;
const never = () => () => undefined;
/** Можно ли играть видео: не на сервере, не «без анимации», не экономия трафика. */
const playable = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches && connection()?.saveData !== true;
const quick = () => !/2g|3g/.test(connection()?.effectiveType ?? '');
const onHide = (tell: () => void) => {
  document.addEventListener('visibilitychange', tell);
  return () => document.removeEventListener('visibilitychange', tell);
};

/** Кому какой плеер: у кого уже есть — остаётся, новым — от самой дальней карточки. */
function deal(slots: (Place | null)[], places: Place[], at: number): (Place | null)[] {
  const has = (list: (Place | null)[], key?: string) => list.some((p) => p?.key === key);
  const spare = slots
    .map((p, k) => ({ k, far: p ? Math.abs(p.index - at) : Infinity, busy: p !== null && has(places, p.key) }))
    .filter((s) => !s.busy)
    .sort((a, b) => b.far - a.far);
  const next = [...slots];
  places.filter((p) => !has(slots, p.key)).forEach((p, k) => spare[k] && (next[spare[k].k] = p));
  return next;
}

export function Trailers({
  places,
  live,
  at,
  muted,
  paused,
  open,
  onRefused
}: {
  /** Карточка на экране и две следующие — те, у кого есть трейлер. */
  places: Place[];
  /** Ключ карточки на экране и её место. */
  live: string | null;
  at: number;
  muted: boolean;
  /** Ключ карточки на паузе. */
  paused: string | null;
  /** Открыта ли сама лента, а не соседняя вкладка кино. */
  open: boolean;
  onRefused: () => void;
}) {
  const allowed = useSyncExternalStore(never, playable, () => false);
  const fast = useSyncExternalStore(never, quick, () => true);
  const hidden = useSyncExternalStore(onHide, () => document.visibilityState === 'hidden', () => false);
  const away = hidden || !open;

  // Следующих греть — когда карточка встала и её трейлер пошёл: сначала полоса ему.
  const [rested, setRested] = useState<string | null>(null);
  const [rolling, setRolling] = useState<string | null>(null);
  useEffect(() => {
    const linger = window.setTimeout(() => setRested(live), LINGER_MS);
    const warm = window.setTimeout(() => setRolling(live), WARM_MS);
    return () => {
      window.clearTimeout(linger);
      window.clearTimeout(warm);
    };
  }, [live]);
  const ahead = fast && rested === live && rolling === live;

  const wanted = places.filter((p) => p.key === live || ahead);
  const sign = wanted.map((p) => p.key).join(' ');
  const [dealt, setDealt] = useState('');
  const [slots, setSlots] = useState<(Place | null)[]>([null, null, null]);
  if (sign !== dealt) {
    setDealt(sign);
    setSlots(deal(slots, wanted, at));
  }

  const [asleep, setAsleep] = useState(false);
  if (asleep && !away) setAsleep(false);
  useEffect(() => {
    if (!away) return;
    const id = window.setTimeout(() => setAsleep(true), SLEEP_MS);
    return () => window.clearTimeout(id);
  }, [away]);

  if (!allowed || asleep) return null;
  return slots.map((slot, k) => {
    // Новая очередь могла передвинуть карточку: место — всегда нынешнее.
    const place = places.find((p) => p.key === slot?.key) ?? slot;
    return place ? (
      <Screen key={k} place={place} at={at} live={place.key === live && !away} sound={!muted} held={place.key === paused} onPlaying={setRolling} onRefused={onRefused} />
    ) : null;
  });
}

function Screen({
  place,
  at,
  live,
  sound,
  held,
  onPlaying,
  onRefused
}: {
  place: Place;
  /** Место карточки на экране. */
  at: number;
  live: boolean;
  sound: boolean;
  held: boolean;
  onPlaying: (key: string) => void;
  onRefused: () => void;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const player = useRef<Player | null>(null);
  /** Карточка, на которой видео уже без накладки YouTube. */
  const [clear, setClear] = useState<string | null>(null);
  const refused = useRef(onRefused);
  useEffect(() => {
    refused.current = onRefused;
  }, [onRefused]);

  const create = useCallback(
    (node: HTMLDivElement) =>
      new Player(node, {
        clear: setClear,
        playing: onPlaying,
        refused: () => refused.current(),
        gone: (id, key) => void trailerBroken({ id, key }).catch(() => undefined)
      }),
    [onPlaying]
  );
  useEffect(() => {
    if (!box.current) return;
    const made = create(box.current);
    player.current = made;
    return () => made.destroy();
  }, [create]);
  useEffect(() => player.current?.show(place), [place, create]);
  useEffect(() => player.current?.set({ live, sound, held }), [live, sound, held, create]);

  const ready = clear === place.key;
  const index = ready ? place.index : at;
  return (
    <div
      aria-hidden="true"
      data-trailer={place.key}
      className={`pointer-events-none absolute inset-x-0 z-[1] [container-type:size] ${CARD_FRAME}`}
      style={{ height: CARD_HEIGHT, top: `calc((${CARD_HEIGHT} + var(--card-gap)) * ${index} + var(--card-gap) / 2)` }}
    >
      {/* 16:9 растягивается до «накрыть карточку» любой формы и чуть больше. */}
      <div
        ref={box}
        className={`absolute left-1/2 top-1/2 h-[max(100cqh,56.25cqw)] w-[max(100cqw,177.78cqh)] -translate-x-1/2 -translate-y-1/2 scale-[1.18] lg:scale-[1.02] ${
          // Прячется сразу, без растворения: под ним уже чужие кнопки или чужая карточка.
          ready && !held ? 'opacity-100 transition-opacity duration-300' : 'opacity-0'
        }`}
      />
    </div>
  );
}
