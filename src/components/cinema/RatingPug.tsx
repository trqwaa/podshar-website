'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

import { HeadFront } from '@/components/gym/PugHead';
import { C, Initial } from '@/components/gym/pug-parts';
import { moodFrame, moodOf } from './pug-mood';

/**
 * Живой мопс-киношник над оценкой: та же голова, что у мопса в зале
 * (`HeadFront`), но с подвижными бровями, веками и ртом (`mood`) и с бабочкой
 * — как на его фото. Следит за оценкой, которую выбирают: на 1 — гримаса
 * отвращения и «нет» головой, на 10 — глаза закрыты от кайфа, язык, румянец,
 * сердечки; между — плавно.
 *
 * Как `PugRig`: кадр считается в `requestAnimationFrame` и пишется прямо в
 * DOM атрибутами по `data-part`, React на каждый кадр не перерисовывается.
 * Новая оценка только сдвигает цель; настроение догоняет её само, за
 * четверть секунды. Первый кадр — при рендере, через `Initial`.
 *
 * Без движения (`prefers-reduced-motion`) — сразу нужное лицо, без дыхания,
 * моргания и покачивания. Тени нет ни у чего.
 */
export function RatingPug({ rating, className = '', title }: { rating: number | null; className?: string; title?: string }) {
  const svg = useRef<SVGSVGElement | null>(null);
  const reduce = Boolean(useReducedMotion());
  const target = useRef(moodOf(rating));
  const current = useRef(moodOf(rating));
  const wake = useRef<(() => void) | null>(null);
  // Первый кадр — один раз, с тем, с чего начнёт анимация.
  const [initial] = useState(() => moodFrame(moodOf(rating), 0, true));

  useLayoutEffect(() => {
    target.current = moodOf(rating);
    wake.current?.();
  }, [rating]);

  useLayoutEffect(() => {
    const root = svg.current;
    if (!root) return;
    const parts = new Map<string, Element[]>();
    root.querySelectorAll('[data-part]').forEach((el) => {
      const key = el.getAttribute('data-part') as string;
      parts.set(key, [...(parts.get(key) ?? []), el]);
    });
    const paint = (m: number, t: number) => {
      for (const [part, attrs] of moodFrame(m, t, reduce)) {
        for (const el of parts.get(part) ?? []) for (const [attr, value] of Object.entries(attrs)) el.setAttribute(attr, value);
      }
    };

    if (reduce) {
      // Без анимации: лицо меняется сразу, когда меняется оценка.
      const now = () => {
        current.current = target.current;
        paint(current.current, 0);
      };
      wake.current = now;
      now();
      return () => {
        wake.current = null;
      };
    }

    let raf = 0;
    let last = 0;
    let t = 0;
    const frame = (time: number) => {
      const dt = last ? Math.min(0.1, (time - last) / 1000) : 0;
      last = time;
      t += dt;
      // Догоняет цель экспонентой: быстро в начале, мягко у цели.
      current.current += (target.current - current.current) * (1 - Math.exp(-dt * 9));
      paint(current.current, t);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    wake.current = null;
    return () => cancelAnimationFrame(raf);
  }, [reduce]);

  return (
    <Initial.Provider value={initial}>
      <svg ref={svg} viewBox="0 0 120 112" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} className={className}>
        <g transform="translate(60 51) scale(1.08)">
          <g data-part="headM" {...initial.get('headM')}>
            {/* Бабочка под подбородком — как на фото киношника. */}
            <path d="M-13 38L-2 42.5L-13 47Z M13 38L2 42.5L13 47Z" fill={C.ink} stroke={C.ink} strokeWidth={1.6} strokeLinejoin="round" />
            <rect x={-2.6} y={39.6} width={5.2} height={5.8} rx={1.4} fill={C.ink} stroke={C.white} strokeOpacity={0.35} strokeWidth={0.8} />
            <HeadFront outline />
            <HeadFront mood />
          </g>
        </g>
        {/* Сердечки на кайфе: всплывают справа и слева от ушей. */}
        {[
          [101, 22, 1],
          [17, 28, 2]
        ].map(([x, y, k]) => (
          <g key={k} data-part={`heart${k}`} {...initial.get(`heart${k}`)}>
            <path
              d={`M${x} ${y + 5}C${x - 7} ${y} ${x - 4} ${y - 5} ${x} ${y - 1.6}C${x + 4} ${y - 5} ${x + 7} ${y} ${x} ${y + 5}Z`}
              fill="rgb(var(--loss))"
            />
          </g>
        ))}
      </svg>
    </Initial.Provider>
  );
}
