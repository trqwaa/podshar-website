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
 * сердечки; между — плавно. Сигара в углу рта и роза в петлице — с фото
 * киношника; сигара обвисает на плохом и задирается на хорошем.
 *
 * Как `PugRig`: кадр считается в `requestAnimationFrame` и пишется прямо в
 * DOM атрибутами по `data-part`, React на каждый кадр не перерисовывается.
 * Новая оценка только сдвигает цель; настроение догоняет её само, за
 * четверть секунды. Первый кадр — при рендере, через `Initial`.
 *
 * Без движения (`prefers-reduced-motion`) — сразу нужное лицо, без дыхания,
 * моргания и покачивания. Тени нет ни у чего.
 */
/** Табак — тёмная шерсть маски с рыжиной кровью; пепел — серый из туши. Смеси токенов, своих цветов нет. */
const CIGAR = 'color-mix(in oklab, rgb(var(--pug-mask)) 62%, rgb(var(--loss)))';
const ASH = 'color-mix(in oklab, rgb(var(--ink)) 28%, rgb(var(--surface)))';

/**
 * Сигара во рту: слоем **под** линией рта и брылями (`mouthSlot` у
 * `HeadFront`), а кончик зажат губой — тёмным пятном маски со светлым
 * контуром губы поверх табака. Поверх всей морды она лежала «на рту», а не
 * во рту (NellleT, 17 декабря 2026). Ходит вместе с уголком рта — кадр `cigarM`.
 */
function cigarInMouth(initial: Map<string, Record<string, string>>) {
  return (
    <g data-part="cigarM" {...initial.get('cigarM')}>
      {[1, 2].map((k) => (
        <g key={k} data-part={`smoke${k}`} {...initial.get(`smoke${k}`)}>
          <path d={k === 1 ? 'M35-2Q32-6 35-10Q38-14 35-18' : 'M37-3Q40-7 37-11Q34-15 37-19'} stroke={C.ink} strokeOpacity={0.3} strokeWidth={1.4} fill="none" strokeLinecap="round" />
        </g>
      ))}
      <path d="M-4-3.8H30V3.8H-4Z" fill={CIGAR} stroke={C.ink} strokeWidth={1.3} strokeLinejoin="round" />
      <path d="M4-1.8H29" stroke={C.white} strokeOpacity={0.22} strokeWidth={1} strokeLinecap="round" />
      <rect x={6} y={-3.8} width={4.6} height={7.6} fill="rgb(var(--curtain-gold))" stroke={C.ink} strokeWidth={0.9} />
      <path d="M30-3.8H33.6Q35.4-3.8 35.4 0Q35.4 3.8 33.6 3.8H30Z" fill={ASH} stroke={C.ink} strokeWidth={1.1} strokeLinejoin="round" />
      <path d="M30.5-3.1V3.1" stroke="rgb(var(--loss))" strokeWidth={1.4} strokeLinecap="round" />
      {/* Губа обхватывает кончик: тень рта и светлый край губы поверх табака. */}
      <ellipse cx={-0.5} cy={0} rx={4.2} ry={5.4} fill={C.mask} />
      <path d="M-1.5-5.2Q3.6-4 4.2 0Q3.6 4 -1.5 5.2" stroke={C.skin} strokeOpacity={0.7} strokeWidth={1.7} fill="none" strokeLinecap="round" />
    </g>
  );
}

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
            <HeadFront mood mouthSlot={cigarInMouth(initial)} />
            {/* Роза в петлице, как на фото. */}
            <g transform="translate(19 44)">
              <path d="M-1 3.5Q-5 6-7 4Q-4 2.6-1 3.5Z" fill={C.queasy} stroke={C.ink} strokeWidth={0.7} />
              <circle r={3.8} fill="rgb(var(--loss))" stroke={C.ink} strokeWidth={0.9} />
              <path d="M-1.8-0.6Q0-2.6 1.8-0.6Q0 1.8-1.8-0.6ZM-2.6 1.2Q0 3.4 2.6 1.2" stroke={C.ink} strokeOpacity={0.45} strokeWidth={0.7} fill="none" />
            </g>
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
