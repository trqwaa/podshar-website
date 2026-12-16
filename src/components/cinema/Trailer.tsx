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
 * `referrerPolicy` у плеера свой: страница отдаёт `same-origin`, а YouTube без
 * адреса сайта отказывается играть (ошибка 153). Уходит только домен.
 */

const ORIGIN = 'https://www.youtube-nocookie.com';
const quiet = () => () => undefined;
/** Можно ли играть видео: не на сервере, не «без анимации», не экономия трафика. */
const playable = () =>
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData !== true;

/** Ставится только у карточки на экране: уехала — плеер снят целиком. */
export function Trailer({ titleId, keys, muted, title }: { titleId: string; keys: string[]; muted: boolean; title: string }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const allowed = useSyncExternalStore(quiet, playable, () => false);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const key = keys[at];

  // Звук — командой плееру, без перезагрузки видео.
  useEffect(() => {
    if (!playing) return;
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: muted ? 'mute' : 'unMute', args: [] }), ORIGIN);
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
      const state = data.event === 'onStateChange' ? data.info : data.event === 'infoDelivery' ? (data.info as { playerState?: number } | null)?.playerState : undefined;
      if (state === 1) setPlaying(true);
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

  if (!allowed || !key) return null;
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    loop: '1',
    playlist: key,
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
        key={key}
        ref={frame}
        title={title}
        src={`${ORIGIN}/embed/${key}?${params}`}
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        tabIndex={-1}
        // Подписаться на события плеера: без «listening» он молчит.
        onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: key, channel: 'widget' }), ORIGIN)}
        className={`absolute left-1/2 top-1/2 border-0 transition-opacity duration-700 ${playing ? 'opacity-100' : 'opacity-0'}`}
        style={{
          width: 'max(100cqw, 177.78cqh)',
          height: 'max(100cqh, 56.25cqw)',
          transform: 'translate(-50%, -50%) scale(1.18)'
        }}
      />
    </div>
  );
}
