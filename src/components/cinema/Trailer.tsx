'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { trailerBroken } from '@/lib/cinema/actions';

/**
 * Трейлер за карточкой ленты — как в тиктоке: видео во весь экран, обрезано по
 * центру, без звука, по кругу. Плеер — YouTube без кук (`youtube-nocookie.com`):
 * видео лежит у YouTube, в базе только ключи. Это единственное осознанное
 * исключение из «браузер в чужие CDN не ходит» (`frame-src` в next.config.mjs):
 * гнать видео через наш сервер — гигабайты трафика Vercel.
 *
 * **Плеер виден, только когда видео реально пошло** — по событию плеера, а не
 * по таймеру. Правообладатель может запретить ролик на чужих сайтах или в
 * Швейцарии («Video unavailable… claimed content»), и узнать это можно только
 * попыткой: на ошибке плеер молча берёт следующий ключ из `keys`, а битый
 * вычёркивается на сервере (`trailerBroken`), чтобы его не грузили остальные.
 * Не сыграл ни один — остаётся кадр или постер под ним.
 *
 * Плеер создаётся только у карточки на экране и снимается, как только она
 * уехала. Без видео — при `prefers-reduced-motion` и в режиме экономии трафика.
 *
 * Обрезка — контейнерными единицами: 16:9 растягивается до «накрыть карточку»
 * любой формы и чуть больше, чтобы спрятать подпись YouTube сверху.
 *
 * **Кнопок плеера не видно** (NellleT, 17 декабря 2026: «убери некст, паузу и
 * предыдущий»). `controls=0` их не снимает: YouTube сам рисует накладку
 * ⏮ ⏸ ⏭ на пару секунд после старта и на всё время паузы, и спрятать её
 * параметром нельзя. Поэтому плеер проявляется только через `SETTLE_MS` после
 * того, как видео пошло, — накладка к тому времени ушла, — а пауза — нажатием
 * на карточку (`paused`): плеер **снимается**, запомнив секунду, на экране —
 * кадр и наш знак паузы. Сняли паузу — новый плеер с той же секунды
 * (`start`): у свежего старта накладки нет, а у `playVideo` после паузы она
 * висела секундами. Та же накладка вылезает на каждом повторе ролика по кругу
 * и на подгрузке — поэтому плеер прячется под кадр **на любом уходе из
 * «играет»** и за секунду до конца ролика, а проявляется снова через
 * `SETTLE_MS` после того, как видео опять пошло. Совсем убрать её нельзя:
 * YouTube не даёт; можно только не показывать плеер, пока она на экране.
 *
 * `referrerPolicy` у плеера свой: страница отдаёт `same-origin`, а YouTube без
 * адреса сайта отказывается играть (ошибка 153). Уходит только домен.
 */

const ORIGIN = 'https://www.youtube-nocookie.com';
/** Сколько YouTube держит свою накладку с кнопками после старта: дольше — и её не видно. */
const SETTLE_MS = 2600;
const quiet = () => () => undefined;
/** Можно ли играть видео: не на сервере, не «без анимации», не экономия трафика. */
const playable = () =>
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData !== true;

/** Ставится только у карточки на экране: уехала — плеер снят целиком. */
export function Trailer({ titleId, keys, muted, paused, title }: { titleId: string; keys: string[]; muted: boolean; paused: boolean; title: string }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const allowed = useSyncExternalStore(quiet, playable, () => false);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** Видео идёт уже дольше `SETTLE_MS` — накладка YouTube ушла, можно показывать. */
  const [settled, setSettled] = useState(false);
  const key = keys[at];
  /** Секунда, на которой стоит видео: с неё новый плеер после паузы. */
  const second = useRef(0);
  const length = useRef(0);
  const last = useRef<number | null>(null);
  /** Сколько раз видео снова пошло (повтор, подгрузка): каждый раз — заново ждать `SETTLE_MS`. */
  const [run, setRun] = useState(0);
  const [resumeAt, setResumeAt] = useState(0);
  const command = (func: string) => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), ORIGIN);

  // Пошло — проявиться не сразу, а когда накладка YouTube ушла.
  useEffect(() => {
    if (!playing || paused) return;
    const timer = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [playing, paused, resumeAt, run]);

  // Пауза — плеер снимается; сняли паузу — новый с той же секунды. Состояние —
  // следующей задачей, не внутри эффекта: так React не перерисовывает дважды.
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (paused) {
        setPlaying(false);
        setSettled(false);
      } else if (second.current > 0) setResumeAt(Math.floor(second.current));
    }, 0);
    return () => window.clearTimeout(id);
  }, [paused]);

  // Звук — командой плееру, без перезагрузки видео.
  useEffect(() => {
    if (!playing) return;
    command(muted ? 'mute' : 'unMute');
  }, [muted, playing]);

  // События плеера: пошло — показать; ошибка — следующий ключ.
  useEffect(() => {
    if (!key) return;
    const failed = () => {
      void trailerBroken({ id: titleId, key }).catch(() => undefined);
      setPlaying(false);
      setAt((n) => n + 1);
    };
    const listen = (e: MessageEvent) => {
      if (e.origin !== ORIGIN || e.source !== frame.current?.contentWindow) return;
      let data: { event?: string; info?: unknown } | null = null;
      try {
        data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (!data) return;
      const info = data.event === 'infoDelivery' ? (data.info as { playerState?: number; currentTime?: number; duration?: number } | null) : null;
      if (typeof info?.duration === 'number' && info.duration > 0) length.current = info.duration;
      if (typeof info?.currentTime === 'number') {
        // Время прыгнуло назад — ролик пошёл по кругу, даже если «играет» не сменилось.
        if (info.currentTime < second.current - 2) setRun((n) => n + 1);
        second.current = info.currentTime;
        // За секунду до конца — под кадр: повтор по кругу начнётся с накладкой.
        if (length.current && info.currentTime > length.current - 1.2) setSettled(false);
      }
      const state = data.event === 'onStateChange' ? data.info : info?.playerState;
      if (typeof state === 'number' && state !== last.current) {
        if (state === 1) {
          setPlaying(true);
          setRun((n) => n + 1);
        } else if (last.current === 1) setSettled(false);
        last.current = state;
      }
      if (data.event === 'onError') failed();
    };
    window.addEventListener('message', listen);
    // Заглох и не начал за десять секунд — тоже следующий, без вычёркивания.
    const slow = window.setTimeout(() => setAt((n) => (playing ? n : n + 1)), 10_000);
    return () => {
      window.removeEventListener('message', listen);
      window.clearTimeout(slow);
    };
  }, [key, titleId, playing]);

  if (!allowed || !key || paused) return null;
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    loop: '1',
    playlist: key,
    start: String(resumeAt),
    playsinline: '1',
    rel: '0',
    iv_load_policy: '3',
    disablekb: '1',
    enablejsapi: '1',
    origin: typeof window === 'undefined' ? '' : window.location.origin
  });

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden [container-type:size]">
      <iframe
        key={`${key}:${resumeAt}`}
        ref={frame}
        title={title}
        src={`${ORIGIN}/embed/${key}?${params}`}
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        tabIndex={-1}
        // Подписаться на события плеера: без «listening» он молчит.
        onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: key, channel: 'widget' }), ORIGIN)}
        className={`absolute left-1/2 top-1/2 border-0 transition-opacity duration-700 ${playing && settled && !paused ? 'opacity-100' : 'opacity-0'}`}
        style={{
          width: 'max(100cqw, 177.78cqh)',
          height: 'max(100cqh, 56.25cqw)',
          transform: 'translate(-50%, -50%) scale(1.18)'
        }}
      />
    </div>
  );
}
