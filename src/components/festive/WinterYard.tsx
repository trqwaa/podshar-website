'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

import { setSnow, useSnow } from './snow-pref';
import { Drifts, Fir, SnowmanBig, SnowmanSmall } from './YardArt';

/**
 * Двор на главной под реактором: сугробы, ёлка, два снеговика и мопс Дед
 * Мороз в полный рост. Стоит неделю (`lib/festive.ts`).
 *
 * Мопс — кнопка: каждое нажатие — следующая фраза в пузыре и кайф на морде.
 * Большой снеговик — выключатель снега на всём сайте. Слова приходят с
 * сервера готовыми: возить каталог праздника в каждую страницу незачем.
 *
 * Мопс догружается отдельным куском и только в браузере: рисунок головы —
 * ~6 КБ, а `useId` в нём с ленивой загрузкой на сервере расходится
 * (`AssistantAvatar.tsx`). Место под него стоит сразу, ничего не прыгает.
 */
const MorozPug = dynamic(() => import('./MorozPug').then((m) => m.MorozPug), { ssr: false });

export type YardWords = {
  pug: string;
  snowOff: string;
  snowOn: string;
  saidOff: string;
  saidOn: string;
  /** Первая — поздравление, она же встречает; дальше — по кругу. */
  lines: string[];
};

/** Сколько пузырь висит сам: прочитать две строки не торопясь. */
const SAY_MS = 7000;

/** Отклик на нажатие: подпрыгнул или качнулся. Просили меньше движения — стоит. */
function jolt(el: HTMLElement | null, poses: string[], ms: number) {
  if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.animate(
    poses.map((transform) => ({ transform })),
    { duration: ms, easing: 'ease-in-out' }
  );
}

export function WinterYard({ words }: { words: YardWords }) {
  const snow = useSnow() !== false;
  const [said, setSaid] = useState<{ who: 'pug' | 'snowman'; text: string } | null>(null);
  const [happy, setHappy] = useState(false);
  const pug = useRef<HTMLSpanElement>(null);
  const snowman = useRef<HTMLSpanElement>(null);
  const next = useRef(0);
  const hush = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const calm = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const say = (who: 'pug' | 'snowman', text: string) => {
    clearTimeout(hush.current);
    setSaid({ who, text });
    hush.current = setTimeout(() => setSaid(null), SAY_MS);
  };

  // Здоровается сам, один раз за заход на главную, — но не под заставкой дня
  // и не под окном: ждёт, пока на экране ничего поверх не останется.
  useEffect(() => {
    const wait = setInterval(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      clearInterval(wait);
      if (next.current > 0) return;
      next.current = 1;
      say('pug', words.lines[0]);
    }, 900);
    return () => clearInterval(wait);
  }, [words]);

  // Отдельно от приветствия: `words` приходят заново с каждым обновлением
  // страницы, и пузырь, у которого сняли таймер, остался бы висеть.
  useEffect(
    () => () => {
      clearTimeout(hush.current);
      clearTimeout(calm.current);
    },
    []
  );

  const pokePug = () => {
    say('pug', words.lines[next.current % words.lines.length]);
    next.current += 1;
    jolt(pug.current, ['none', 'translateY(-10px) rotate(-1.5deg)', 'none'], 520);
    setHappy(true);
    clearTimeout(calm.current);
    calm.current = setTimeout(() => setHappy(false), 1700);
  };

  const pokeSnowman = () => {
    setSnow(!snow);
    jolt(snowman.current, ['none', 'rotate(-6deg)', 'rotate(5deg)', 'rotate(-3deg)', 'none'], 900);
    say('snowman', snow ? words.saidOff : words.saidOn);
  };

  return (
    <>
      {/* Сугробы — под реактором, фигуры — над ним: кольцо от нажатия уходит за мопса. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-28 overflow-hidden rounded-b-[0.7rem] lg:h-32 xl:h-56">
        <Drifts className="h-full w-full" />
      </div>

      {/* На широком экране двор — поле: фигуры стоят выше, чтобы мопса было видно без прокрутки. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex h-0 items-end justify-between px-2 pb-3 sm:px-4 lg:px-6 xl:bottom-20">
        <div className="relative flex items-end">
          <Fir className="absolute bottom-3 left-0 h-[9.5rem] w-auto sm:h-48 lg:h-60" />
          <button
            type="button"
            onClick={pokePug}
            aria-label={words.pug}
            className="pointer-events-auto relative ml-8 block h-[11rem] w-[8.7rem] cursor-pointer rounded sm:ml-14 sm:h-[13rem] sm:w-[10.3rem] lg:ml-16 lg:h-[16rem] lg:w-[12.7rem]"
          >
            <span ref={pug} className="block h-full w-full origin-bottom">
              <MorozPug happy={happy} className="h-full w-full" />
            </span>
          </button>
          {said?.who === 'pug' ? <Bubble text={said.text} className="left-2 sm:left-10" tail="left-20 sm:left-24" /> : null}
        </div>

        <div className="relative flex items-end">
          <SnowmanSmall className="h-[4.6rem] w-auto sm:h-24 lg:h-32" />
          <button
            type="button"
            onClick={pokeSnowman}
            aria-label={snow ? words.snowOff : words.snowOn}
            title={snow ? words.snowOff : words.snowOn}
            className="pointer-events-auto -ml-2 block h-[7.4rem] cursor-pointer rounded sm:h-40 lg:h-[12.5rem]"
          >
            <span ref={snowman} className="block h-full origin-bottom">
              <SnowmanBig asleep={!snow} className="h-full w-auto" />
            </span>
          </button>
          {said?.who === 'snowman' ? <Bubble text={said.text} className="right-0" tail="right-12" /> : null}
        </div>
      </div>

      <p role="status" className="sr-only">
        {said?.text ?? ''}
      </p>
    </>
  );
}

/** Пузырь с фразой: заливка и рамка, как у всех плиток, и хвостик углом. */
function Bubble({ text, className, tail }: { text: string; className: string; tail: string }) {
  return (
    <span
      key={text}
      aria-hidden="true"
      className={`absolute bottom-full mb-2 block w-max max-w-[15rem] animate-rise-in rounded-block border-2 border-ink bg-surface px-4 py-2.5 text-[0.9375rem] font-medium leading-snug text-ink sm:max-w-[18rem] xl:max-w-[15.5rem] ${className}`}
    >
      {text}
      <span className={`absolute -bottom-[9px] h-4 w-4 rotate-45 border-b-2 border-r-2 border-ink bg-surface ${tail}`} />
    </span>
  );
}
