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
 * сердечки; между — плавно. Сигара в углу рта, смокинг с бабочкой и роза на
 * лацкане — с фото киношника; сигара обвисает на плохом и задирается на
 * хорошем.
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

/** Смокинг: чёрная шерсть пиджака и атлас лацканов чуть светлее — смеси туши. */
const TUX = 'color-mix(in oklab, rgb(var(--ink)) 88%, rgb(var(--surface)))';
const SATIN = 'color-mix(in oklab, rgb(var(--ink)) 68%, rgb(var(--surface)))';

/**
 * Сигара во рту: слоем **под** линией рта и брылями (`mouthSlot` у
 * `HeadFront`), начинается прямо в уголке рта, и кончик сужен — его сжали
 * губы. Ни «второго рта» вокруг кончика, ни обводки губы (NellleT, 18 декабря
 * 2026: «как бы в подрту»): линия рта сама ложится поверх табака. Ходит
 * вместе с уголком рта — кадр `cigarM`.
 */
function cigarInMouth(initial: Map<string, Record<string, string>>) {
  return (
    <g data-part="cigarM" {...initial.get('cigarM')}>
      {[1, 2].map((k) => (
        <g key={k} data-part={`smoke${k}`} {...initial.get(`smoke${k}`)}>
          <path d={k === 1 ? 'M35-2Q32-6 35-10Q38-14 35-18' : 'M37-3Q40-7 37-11Q34-15 37-19'} stroke={C.ink} strokeOpacity={0.3} strokeWidth={1.4} fill="none" strokeLinecap="round" />
        </g>
      ))}
      {/* Кончик у губ уже — сжат; дальше сигара во всю толщину. */}
      <path d="M0-2.5L5-3.8H30V3.8H5L0 2.5Z" fill={CIGAR} stroke={C.ink} strokeWidth={1.3} strokeLinejoin="round" />
      <path d="M0.4-2.2V2.2" stroke={C.mask} strokeWidth={1.8} strokeLinecap="round" />
      <path d="M5-1.8H29" stroke={C.white} strokeOpacity={0.22} strokeWidth={1} strokeLinecap="round" />
      <rect x={6} y={-3.8} width={4.6} height={7.6} fill="rgb(var(--curtain-gold))" stroke={C.ink} strokeWidth={0.9} />
      <path d="M30-3.8H33.6Q35.4-3.8 35.4 0Q35.4 3.8 33.6 3.8H30Z" fill={ASH} stroke={C.ink} strokeWidth={1.1} strokeLinejoin="round" />
      <path d="M30.5-3.1V3.1" stroke="rgb(var(--loss))" strokeWidth={1.4} strokeLinecap="round" />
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
      <svg data-day="" ref={svg} viewBox="0 0 120 150" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} className={className}>
        {/* Смокинг до самой шкалы (NellleT, 18 декабря 2026: «бабочка есть, а
            костюма нет»): плечи, атласные лацканы, белая рубашка, бабочка у
            воротника, роза на лацкане, платок в кармане и две пуговицы.
            Костюм стоит, голова над ним дышит и качается. */}
        <path d="M2 150C2 126 10 110 26 101C34 96 41 92 45 89L75 89C79 92 86 96 94 101C110 110 118 126 118 150Z" fill={TUX} stroke={C.ink} strokeWidth={2} strokeLinejoin="round" />
        <path d="M45 88L75 88L60 129Z" fill={C.white} stroke={C.ink} strokeWidth={1.2} strokeLinejoin="round" />
        <path d="M60 96V127" stroke={C.ink} strokeOpacity={0.15} strokeWidth={1} />
        <circle cx={60} cy={108} r={1} fill={C.ink} fillOpacity={0.55} />
        <circle cx={60} cy={117} r={1} fill={C.ink} fillOpacity={0.55} />
        <path d="M45 89L60 129L49 132L33 105L38 94Z" fill={SATIN} stroke={C.ink} strokeWidth={1.2} strokeLinejoin="round" />
        <path d="M75 89L60 129L71 132L87 105L82 94Z" fill={SATIN} stroke={C.ink} strokeWidth={1.2} strokeLinejoin="round" />
        <path d="M78 118L89 115.5L88.4 119.6Z" fill={C.white} stroke={C.ink} strokeWidth={0.8} strokeLinejoin="round" />
        <circle cx={60} cy={136} r={1.8} fill={SATIN} stroke={C.ink} strokeWidth={0.8} />
        <circle cx={60} cy={143.5} r={1.8} fill={SATIN} stroke={C.ink} strokeWidth={0.8} />
        {/* Роза на лацкане, как на фото. */}
        <g transform="translate(41 110)">
          <path d="M-1 3.5Q-5 6-7 4Q-4 2.6-1 3.5Z" fill={C.queasy} stroke={C.ink} strokeWidth={0.7} />
          <circle r={3.8} fill="rgb(var(--loss))" stroke={C.ink} strokeWidth={0.9} />
          <path d="M-1.8-0.6Q0-2.6 1.8-0.6Q0 1.8-1.8-0.6ZM-2.6 1.2Q0 3.4 2.6 1.2" stroke={C.ink} strokeOpacity={0.45} strokeWidth={0.7} fill="none" />
        </g>
        {/* Бабочка у воротника — под подбородком: голова её чуть перекрывает. */}
        <path d="M47 86L58 91L47 96Z M73 86L62 91L73 96Z" fill={C.ink} stroke={C.ink} strokeWidth={1.6} strokeLinejoin="round" />
        <rect x={57.4} y={88} width={5.2} height={6} rx={1.4} fill={C.ink} stroke={C.white} strokeOpacity={0.35} strokeWidth={0.8} />
        <g transform="translate(60 51) scale(1.08)">
          <g data-part="headM" {...initial.get('headM')}>
            <HeadFront outline />
            <HeadFront mood mouthSlot={cigarInMouth(initial)} />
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
