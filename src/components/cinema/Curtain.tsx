'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { m as motion, useReducedMotion } from 'framer-motion';

import { CURTAIN_COOKIE } from '@/lib/cinema/keys';

/**
 * Красный занавес на входе в кино: закрыт, когда раздел открывается, и
 * разъезжается в стороны — как в театре. Так попросил NellleT.
 *
 * Раз за заход на сайт: сервер решает по сессионной куке (`CURTAIN_COOKIE`),
 * рисовать ли его, — поэтому закрытый занавес приходит в первом же HTML, и
 * раздел не мелькает до него. Кука ставится, как только занавес начал
 * открываться; браузер закрыли — в следующий раз снова театр.
 *
 * Движение — `transform` полотен, его считает видеокарта, React покадрово не
 * рисует. Складки — градиентами между светом и тенью бархата (токены
 * `--curtain*`), без теней. При `prefers-reduced-motion` занавеса нет вовсе:
 * CSS прячет его до скрипта (`[data-curtain]` в globals.css), а скрипт снимает.
 * Нажатие или клавиша — открыть сразу.
 *
 * `fixed` поверх всего, включая мопса в углу: на секунду это сцена. Стоит в
 * layout раздела, вне карточек с `animate-rise-in`, — их `transform` сделал бы
 * `fixed` относительным карточке.
 */

/** Сколько занавес стоит закрытым, прежде чем поехать: успеть его увидеть. */
const HOLD_MS = 450;
const OPEN_S = 1.15;
const EASE = [0.65, 0, 0.35, 1] as const;

/** Бархат: гребни на свету, впадины в тени, по ширине полотна. */
const FOLDS =
  'repeating-linear-gradient(90deg, rgb(var(--curtain-deep)) 0%, rgb(var(--curtain)) 3.2%, rgb(var(--curtain)) 5.4%, rgb(var(--curtain-deep)) 8.5%)';
/** Сверху и снизу бархат темнее — свет рампы падает на середину. */
const LIGHT =
  'linear-gradient(180deg, rgb(var(--curtain-deep) / 0.85) 0%, transparent 22%, transparent 70%, rgb(var(--curtain-deep) / 0.9) 100%)';

export function Curtain({ title }: { title: string }) {
  const still = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const opened = useRef(false);

  const start = useCallback(() => {
    if (opened.current) return;
    opened.current = true;
    document.cookie = `${CURTAIN_COOKIE}=1; path=/; samesite=lax`;
    setOpen(true);
  }, []);

  useEffect(() => {
    if (still) {
      document.cookie = `${CURTAIN_COOKIE}=1; path=/; samesite=lax`;
      return;
    }
    const timer = window.setTimeout(start, HOLD_MS);
    const key = () => start();
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', key);
    };
  }, [still, start]);

  if (gone || still) return null;

  const panel = (side: 'left' | 'right') => (
    <motion.div
      className="absolute inset-y-0 w-[56%]"
      style={{
        ...(side === 'left' ? { left: '-3%' } : { right: '-3%' }),
        backgroundImage: `${LIGHT}, ${FOLDS}`,
        transformOrigin: side === 'left' ? 'left center' : 'right center'
      }}
      initial={false}
      // Полотно уезжает и собирается к краю: сдвиг и сжатие по ширине вместе
      // читаются как ткань, а не как дверь.
      animate={open ? { x: side === 'left' ? '-88%' : '88%', scaleX: 0.42 } : { x: 0, scaleX: 1 }}
      transition={{ duration: OPEN_S, ease: EASE }}
      onAnimationComplete={() => {
        if (open && side === 'left') setGone(true);
      }}
    >
    </motion.div>
  );

  return (
    <div
      data-curtain=""
      aria-hidden="true"
      onPointerDown={start}
      className="fixed inset-0 z-[70] cursor-pointer overflow-hidden"
    >
      {panel('left')}
      {panel('right')}
      {/* Ламбрекен: бархатная полоса сверху с золотой бахромой. Уходит вверх
          следом за полотнами. */}
      <motion.div
        className="absolute inset-x-0 top-0 h-[11%] min-h-16"
        style={{ backgroundImage: `linear-gradient(180deg, rgb(var(--curtain-deep)) 0%, rgb(var(--curtain)) 100%)` }}
        initial={false}
        animate={open ? { y: '-100%' } : { y: 0 }}
        transition={{ duration: OPEN_S * 0.8, delay: OPEN_S * 0.35, ease: EASE }}
      >
        <span
          className="absolute inset-x-0 bottom-0 h-2.5"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgb(var(--curtain-gold)) 0 6px, rgb(var(--curtain-gold) / 0.55) 6px 9px, transparent 9px 12px)'
          }}
        />
      </motion.div>
      <motion.p
        className="absolute inset-x-0 top-1/2 text-center text-[clamp(2rem,9vw,5.5rem)] font-bold lowercase leading-none tracking-tight text-curtain-gold"
        // Сдвиг на половину — через framer: он пишет весь `transform` сам, и
        // класс с translate молча проиграл бы.
        style={{ y: '-50%' }}
        initial={false}
        animate={open ? { opacity: 0, scale: 0.96 } : { opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
      >
        {title}
      </motion.p>
    </div>
  );
}
