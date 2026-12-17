'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { m as motion, useReducedMotion } from 'framer-motion';

import { CURTAIN_COOKIE } from '@/lib/cinema/keys';
import { CinemaLockup, MarqueeDecor } from './CinemaMarquee';

/**
 * Красный занавес на входе в кино: закрыт, когда раздел открывается, и
 * поднимается, как в театре. Так попросил NellleT.
 *
 * С 17 декабря 2026 — не «двери в стороны», а итальянский подъём: нижний
 * внутренний угол каждого полотна тянет шнур вверх-наружу, к подхвату у
 * края, верх полотна отходит позже, и ткань сворачивается в четвертинку в
 * верхнем углу, а ниже подхвата свисает узким хвостом. Складки при этом
 * собираются к краю — бархат сжимается, а не просто едет.
 *
 * Полотна — пути в SVG на весь экран (`viewBox` 100 × 100 без сохранения
 * пропорций): форму на каждый кадр считает `drape` и пишет прямо в `d`, React
 * покадрово не рисует. Складки — повторяющийся градиент между светом и тенью
 * бархата (токены `--curtain*`), его сжатие — `gradientTransform`. Без теней.
 *
 * Раз за заход на сайт: сервер решает по сессионной куке (`CURTAIN_COOKIE`),
 * рисовать ли его, — поэтому закрытый занавес приходит в первом же HTML, и
 * раздел не мелькает до него. Кука ставится, как только занавес начал
 * открываться; браузер закрыли — в следующий раз снова театр.
 *
 * При `prefers-reduced-motion` занавеса нет вовсе: CSS прячет его до скрипта
 * (`[data-curtain]` в globals.css), а скрипт снимает. Нажатие или клавиша —
 * открыть сразу.
 *
 * `fixed` поверх всего, включая мопса в углу: на секунду это сцена. Стоит в
 * layout раздела, вне карточек с `animate-rise-in`, — их `transform` сделал бы
 * `fixed` относительным карточке.
 */

/** Сколько занавес стоит закрытым, прежде чем поехать: успеть его увидеть. */
const HOLD_MS = 650;
/** Подъём и сколько открытая сцена держится, прежде чем занавес растает. */
const OPEN_MS = 1700;
const FADE_MS = 380;
const EASE = [0.65, 0, 0.35, 1] as const;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const n2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Форма левого полотна в момент `p` ∈ [0, 1] (правое — зеркало). Шнур тянет
 * нижний внутренний угол к подхвату (6, 52); верх отходит позже и меньше —
 * до четверти ширины; ниже подхвата ткань свисает к полу узким хвостом.
 */
function drape(p: number) {
  const pull = inOut(clamp01(p));
  const top = inOut(clamp01((p - 0.18) / 0.82));
  const xt = lerp(51, 23, top);
  const xk = lerp(51, 6, pull);
  const yk = lerp(100, 52, pull);
  const xf = lerp(51, 3.5, inOut(clamp01(p / 0.85)));
  // Внутренний край: от верха дугой к подхвату — та самая «четвертинка».
  const edge = `M${n2(xt)} 0C${n2(xt)} ${n2(yk * 0.5)} ${n2(xk + (xt - xk) * 0.75)} ${n2(yk * 0.9)} ${n2(xk)} ${n2(yk)}C${n2(xk - 1.5)} ${n2(yk + (100 - yk) * 0.45)} ${n2(xf)} ${n2(100 - (100 - yk) * 0.25)} ${n2(xf)} 100`;
  return {
    fill: `M0 0H${n2(xt)}${edge.slice(edge.indexOf('C'))}H0Z`,
    edge,
    tie: `M0 ${n2(yk)}H${n2(xk + 1.2)}`,
    tieOpacity: String(n2(clamp01((p - 0.62) / 0.3))),
    // Складки собираются к краю: полотно уже — и они чаще.
    folds: `scale(${n2(lerp(1, 0.38, pull))} 1)`
  };
}

export function Curtain({ title }: { title: string }) {
  const still = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const opened = useRef(false);
  const root = useRef<SVGSVGElement | null>(null);
  const shell = useRef<HTMLDivElement | null>(null);
  const board = useRef<HTMLDivElement | null>(null);
  const sign = useRef<HTMLSpanElement | null>(null);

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

  // Подъём: кадр за кадром — прямо в атрибуты путей, потом занавес тает.
  useLayoutEffect(() => {
    if (!open) return;
    const svg = root.current;
    if (!svg) return;
    const get = (name: string) => [...svg.querySelectorAll(`[data-drape="${name}"]`)];
    const fills = get('fill');
    const edges = get('edge');
    const ties = get('tie');
    const folds = get('folds');

    // Надпись с занавеса летит на своё место в шапке раздела и там остаётся:
    // ровно та же вывеска в em, поэтому хватает сдвига и масштаба. Плашка
    // под ней тает, пока полотна поднимаются; в шапке надпись спрятана до
    // приземления, чтобы не было двух.
    const target = document.querySelector<HTMLElement>('[data-cinema-sign]');
    // Двигается сама надпись, без полей вокруг: её размер и сравнивается с шапкой.
    const lockup = sign.current?.firstElementChild as HTMLElement | null | undefined;
    const from = lockup?.getBoundingClientRect();
    const to = target?.getBoundingClientRect();
    const ease = 'cubic-bezier(0.65, 0, 0.35, 1)';
    if (target && from && to && to.width > 0 && from.width > 0) {
      const k = to.width / from.width;
      const dx = to.left + to.width / 2 - (from.left + from.width / 2);
      const dy = to.top + to.height / 2 - (from.top + from.height / 2);
      target.style.visibility = 'hidden';
      if (lockup) lockup.style.transformOrigin = 'center';
      lockup?.animate([{ transform: 'none' }, { transform: `translate(${dx}px, ${dy}px) scale(${k})` }], { duration: OPEN_MS, easing: ease, fill: 'forwards' });
    } else {
      sign.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: 'forwards' });
    }
    board.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OPEN_MS * 0.45, easing: 'ease-out', fill: 'forwards' });

    let raf = 0;
    let begin = 0;
    const frame = (now: number) => {
      if (!begin) begin = now;
      const p = Math.min(1, (now - begin) / OPEN_MS);
      const d = drape(p);
      for (const el of fills) el.setAttribute('d', d.fill);
      for (const el of edges) el.setAttribute('d', d.edge);
      for (const el of ties) {
        el.setAttribute('d', d.tie);
        el.setAttribute('opacity', d.tieOpacity);
      }
      for (const el of folds) el.setAttribute('gradientTransform', d.folds);
      if (p < 1) raf = requestAnimationFrame(frame);
      else if (shell.current) {
        // Надпись приземлилась: в шапке — настоящая, на занавесе — тает вместе с ним.
        if (target) target.style.visibility = '';
        shell.current.style.transition = `opacity ${FADE_MS}ms ease-out`;
        shell.current.style.opacity = '0';
        window.setTimeout(() => setGone(true), FADE_MS);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      if (target) target.style.visibility = '';
    };
  }, [open]);

  if (gone || still) return null;

  const closed = drape(0);
  const side = (mirror: boolean) => (
    <g transform={mirror ? 'translate(100 0) scale(-1 1)' : undefined}>
      <path data-drape="fill" d={closed.fill} fill="url(#curtain-folds)" />
      <path data-drape="fill" d={closed.fill} fill="url(#curtain-light)" />
      <path data-drape="edge" d={closed.edge} fill="none" stroke="rgb(var(--curtain-deep))" strokeWidth={5} vectorEffect="non-scaling-stroke" />
      {/* Подхват — золотой шнур поперёк собранного полотна. */}
      <path data-drape="tie" d={closed.tie} opacity={0} fill="none" stroke="rgb(var(--curtain-gold))" strokeWidth={7} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </g>
  );

  return (
    <div ref={shell} data-curtain="" aria-hidden="true" onPointerDown={start} className="fixed inset-0 z-[70] cursor-pointer overflow-hidden">
      <svg ref={root} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <defs>
          {/* Бархат: гребни на свету, впадины в тени, по ширине полотна. */}
          <linearGradient id="curtain-folds" data-drape="folds" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={8.5} y2={0} spreadMethod="repeat">
            <stop offset="0" stopColor="rgb(var(--curtain-deep))" />
            <stop offset="0.38" stopColor="rgb(var(--curtain))" />
            <stop offset="0.64" stopColor="rgb(var(--curtain))" />
            <stop offset="1" stopColor="rgb(var(--curtain-deep))" />
          </linearGradient>
          {/* Сверху и снизу бархат темнее — свет рампы падает на середину. */}
          <linearGradient id="curtain-light" x1={0} y1={0} x2={0} y2={1}>
            <stop offset="0" stopColor="rgb(var(--curtain-deep))" stopOpacity={0.85} />
            <stop offset="0.22" stopColor="rgb(var(--curtain-deep))" stopOpacity={0} />
            <stop offset="0.7" stopColor="rgb(var(--curtain-deep))" stopOpacity={0} />
            <stop offset="1" stopColor="rgb(var(--curtain-deep))" stopOpacity={0.9} />
          </linearGradient>
        </defs>
        {side(false)}
        {side(true)}
      </svg>

      {/* Ламбрекен: бархатная полоса сверху с золотой бахромой. Стоит, пока
          полотна поднимаются, и уходит вверх последним. */}
      <motion.div
        className="absolute inset-x-0 top-0 h-[11%] min-h-16"
        style={{ backgroundImage: `linear-gradient(180deg, rgb(var(--curtain-deep)) 0%, rgb(var(--curtain)) 100%)` }}
        initial={false}
        animate={open ? { y: '-100%' } : { y: 0 }}
        transition={{ duration: 0.7, delay: OPEN_MS / 1000 - 0.45, ease: EASE }}
      >
        <span
          className="absolute inset-x-0 bottom-0 h-2.5"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, rgb(var(--curtain-gold)) 0 6px, rgb(var(--curtain-gold) / 0.55) 6px 9px, transparent 9px 12px)'
          }}
        />
      </motion.div>

      {/* Вывеска на занавесе — та же, что в шапке раздела; при подъёме
          надпись перелетает в шапку, а плашка тает. */}
      <div className="absolute inset-x-0 top-1/2 mx-auto flex w-[min(94vw,52rem)] -translate-y-1/2 justify-center">
        <div ref={board} className="absolute inset-0 overflow-hidden rounded-block border-2 border-curtain-gold/80 bg-curtain-deep/85">
          <MarqueeDecor />
        </div>
        <span ref={sign} className="relative block px-5 pb-7 pt-9 sm:px-10 sm:pb-10 sm:pt-12">
          <CinemaLockup title={title} size="curtain" />
        </span>
      </div>
    </div>
  );
}
