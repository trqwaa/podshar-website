'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

import { moodFrame } from '@/components/cinema/pug-mood';
import { HeadFront } from '@/components/gym/PugHead';
import { C, Initial } from '@/components/gym/pug-parts';
import css from './festive.module.css';

/**
 * Мопс Дед Мороз в полный рост — стоит на главной, а не сидит в углу.
 *
 * Голова та же, что в зале и в кино (`HeadFront`, `mood`), и живёт так же:
 * кадр считается в `requestAnimationFrame` и пишется прямо в DOM по
 * `data-part`. Борода, усы и шапка лежат внутри головы и качаются вместе с
 * ней. Дед Мороз, а не Санта: боярская шапка с опушкой, шуба до валенок,
 * кушак и посох; варежки зелёные, чтобы на красном их было видно.
 *
 * За краем экрана не рисует ни кадра. Просили меньше движения — стоит.
 */
const COAT = 'rgb(var(--curtain))';
const FOLD = 'rgb(var(--curtain-deep))';
const GOLD = 'rgb(var(--curtain-gold))';
const FUR = 'rgb(var(--surface))';
const FROST = 'rgb(var(--flake))';
const FELT = 'color-mix(in oklab, rgb(var(--ink)) 46%, rgb(var(--surface)))';
const SACK = 'color-mix(in oklab, rgb(var(--curtain-gold)) 48%, rgb(var(--pug-mask)))';
const SACK_DARK = 'color-mix(in oklab, rgb(var(--curtain-gold)) 26%, rgb(var(--pug-mask)))';
const MITTEN = 'rgb(var(--fir))';

/** Обычное лицо — доволен; от нажатия — кайф. Опоры настроения — `pug-mood.ts`. */
const CALM = 0.8;
const BLISS = 1;

const ink = { stroke: C.ink, strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** Снежинка-узор: шесть лучей с усиками, одной линией. */
function Star({ x, y, r, width = 1.6 }: { x: number; y: number; r: number; width?: number }) {
  const k = r / 10;
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`} fill="none" stroke={GOLD} strokeWidth={width / k} strokeLinecap="round">
      {[0, 60, 120].map((turn) => (
        <path key={turn} transform={`rotate(${turn})`} d="M0-10V10M-3-8.4L0-5.6L3-8.4M-3 8.4L0 5.6L3 8.4" />
      ))}
    </g>
  );
}

export function MorozPug({ happy, close = false, className = '' }: { happy: boolean; /** Только морда — рядом с репликой. */ close?: boolean; className?: string }) {
  const svg = useRef<SVGSVGElement | null>(null);
  const still = Boolean(useReducedMotion());
  const target = useRef(CALM);
  const [initial] = useState(() => moodFrame(CALM, 0, true));
  // Без движения лицо меняет сам эффект, с движением — только цель выше.
  const frozen = still && happy;

  useLayoutEffect(() => {
    target.current = happy ? BLISS : CALM;
  }, [happy]);

  useLayoutEffect(() => {
    const root = svg.current;
    if (!root) return;
    const parts = new Map<string, Element[]>();
    root.querySelectorAll('[data-part]').forEach((el) => {
      const key = el.getAttribute('data-part') as string;
      parts.set(key, [...(parts.get(key) ?? []), el]);
    });
    const paint = (m: number, t: number) => {
      for (const [part, attrs] of moodFrame(m, t, still)) {
        for (const el of parts.get(part) ?? []) for (const [attr, value] of Object.entries(attrs)) el.setAttribute(attr, value);
      }
    };
    if (still) {
      paint(frozen ? BLISS : CALM, 0);
      return;
    }

    let raf = 0;
    let last = 0;
    let t = 0;
    let mood = CALM;
    const frame = (time: number) => {
      const dt = last ? Math.min(0.1, (time - last) / 1000) : 0;
      last = time;
      t += dt;
      mood += (target.current - mood) * (1 - Math.exp(-dt * 9));
      paint(mood, t);
      raf = requestAnimationFrame(frame);
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      last = 0;
      if (entry?.isIntersecting) raf = requestAnimationFrame(frame);
    });
    watch.observe(root);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [still, frozen]);

  return (
    <Initial.Provider value={initial}>
      <svg data-day="" ref={svg} viewBox={close ? '36 6 118 118' : '0 0 190 240'} aria-hidden="true" className={`${close ? '' : 'overflow-visible'} ${className}`}>
        {/* Мешок за спиной: торчат подарок и конфета-трость. */}
        <g>
          <path d="M162 182V158C162 145 178 145 178 157" fill="none" stroke={C.ink} strokeWidth={8} strokeLinecap="round" />
          <path d="M162 182V158C162 145 178 145 178 157" fill="none" stroke={FUR} strokeWidth={4.6} strokeLinecap="round" />
          <path d="M160 168L164 164M160 158.6L164.2 156M164.6 148.6L168 152M172.6 148L171.4 152" stroke="rgb(var(--bulb-red))" strokeWidth={2.6} />
          <rect x={133} y={150} width={24} height={22} rx={1.5} transform="rotate(-10 145 161)" fill="rgb(var(--bulb-blue))" {...ink} strokeWidth={1.6} />
          <path d="M143.6 149.4L148 172" stroke={GOLD} strokeWidth={3.6} />
          <path d="M126 232C118 214 124 190 138 178L134 170Q152 176 172 169L168 178C184 190 190 214 182 232Q154 238 126 232Z" fill={SACK} {...ink} />
          <path d="M126 232C118 214 124 190 138 178Q134 204 140 235Q132 234 126 232Z" fill={SACK_DARK} fillOpacity={0.75} />
          <path d="M160 182Q168 200 166 222M150 184Q152 196 150 206" stroke={SACK_DARK} strokeWidth={1.8} fill="none" strokeLinecap="round" />
          <path d="M137 178Q153 185 169 178" stroke={GOLD} strokeWidth={4} fill="none" strokeLinecap="round" />
        </g>

        {/* Посох: лёд с золотой лентой, наверху снежинка. */}
        <g>
          <path d="M27 38V232" stroke={C.ink} strokeWidth={7.4} strokeLinecap="round" />
          <path d="M27 38V232" stroke="color-mix(in oklab, rgb(var(--flake)) 55%, rgb(var(--surface)))" strokeWidth={4.4} strokeLinecap="round" />
          {[60, 84, 108, 132, 156, 180, 204].map((y) => (
            <path key={y} d={`M24.8 ${y + 6}L29.2 ${y}`} stroke={GOLD} strokeWidth={2.4} />
          ))}
          <circle cx={27} cy={26} r={14.5} fill="color-mix(in oklab, rgb(var(--flake)) 32%, rgb(var(--surface)))" {...ink} strokeWidth={1.8} />
          <Star x={27} y={26} r={10.5} width={2} />
        </g>

        {/* Валенки. */}
        <path d="M67 206H90V227Q90 233 84 233H60Q53 233 54 226Q56 220 67 219Z" fill={FELT} {...ink} />
        <path d="M123 206H100V227Q100 233 106 233H130Q137 233 136 226Q134 220 123 219Z" fill={FELT} {...ink} />

        <g className={css.breathe}>
        {/* Шуба: запах с опушкой, складки по бокам, узор и кушак. */}
        <path d="M68 118C52 130 46 168 40 208Q95 224 150 208C144 168 138 130 122 118Z" fill={COAT} {...ink} />
        <path d="M68 118C52 130 46 168 40 208Q50 211 60 212.6C57 182 60 150 72 126Z" fill={FOLD} fillOpacity={0.55} />
        <path d="M122 118C138 130 144 168 150 208Q140 211 130 212.6C133 182 130 150 118 126Z" fill={FOLD} fillOpacity={0.55} />
        <path d="M78 180Q76 198 77 214M112 180Q114 198 113 214" stroke={FOLD} strokeOpacity={0.6} strokeWidth={1.8} fill="none" strokeLinecap="round" />
        <Star x={70} y={194} r={8} />
        <Star x={120} y={194} r={8} />
        <path d="M87 122L85.5 218Q95 219.4 104.5 218L103 122Z" fill={FUR} {...ink} strokeWidth={1.6} />
        <path d="M39 202Q36 202 36 208Q36 214 40 215Q95 231 150 215Q154 214 154 208Q154 202 151 202Q95 218 39 202Z" fill={FUR} {...ink} strokeWidth={1.8} />
        <path d="M50 209.6Q54 213.6 58 211.6M72 214.6Q76 218.4 80 216M110 216.4Q114 219 118 215.4M132 212Q136 214.4 140 210.4" stroke={FROST} strokeWidth={1.6} fill="none" strokeLinecap="round" />
        <path d="M50.4 164Q95 178 139.6 164L141.4 174.4Q95 189 48.6 174.4Z" fill={GOLD} {...ink} strokeWidth={1.7} />
        <path d="M91 183L84 205L91.5 202.4L96 206.4L98 184Z" fill={GOLD} {...ink} strokeWidth={1.5} />
        <circle cx={94} cy={177.6} r={6.2} fill={GOLD} {...ink} strokeWidth={1.6} />

        {/* Левая рука держит посох. */}
        <path d="M71 121C56 124 40 138 29 154L43 168C54 158 66 150 75 146Z" fill={COAT} {...ink} />
        <path d="M43 168C54 158 66 150 75 146L74 138C62 142 48 152 38 163Z" fill={FOLD} fillOpacity={0.45} />
        <path d="M14 163Q15 153 25 153Q36 153 38 163Q39 175 27 176Q15 176 14 163Z" fill={MITTEN} {...ink} />
        <path d="M22 162Q28 158 33 162" stroke={FUR} strokeOpacity={0.5} strokeWidth={1.6} fill="none" strokeLinecap="round" />
        <path d="M24.6 149.6Q28 145.6 32 149L46 162.6Q49.4 166.4 46 169.6Q42.4 172.6 38.6 169.4L25 156.4Q21.6 153 24.6 149.6Z" fill={FUR} {...ink} strokeWidth={1.7} />

        {/* Правая машет от плеча. */}
        <g transform="translate(5 1)">
          <g className={css.wave}>
          <path d="M157.6 62Q168 56 175 65Q181 75 173.6 84Q165 92 156 85L150 75Q147 68 151.4 66.4Q155 65.6 156.6 70Z" fill={MITTEN} {...ink} />
          <path d="M119 120C134 118 148 104 154 88L171 95C166 118 148 142 126 147Z" fill={COAT} {...ink} />
          <path d="M126 147C148 142 166 118 171 95L165 92.6C160 114 144 132 124 138Z" fill={FOLD} fillOpacity={0.5} />
          <path d="M150.6 80.6Q152.6 76.6 157 78L175.4 85.6Q179.6 87.8 178 92.2Q176 96.6 171.4 95L153 87.4Q148.8 85.2 150.6 80.6Z" fill={FUR} {...ink} strokeWidth={1.7} />
          </g>
        </g>

        {/* Воротник. */}
        <path d="M58 112Q52 122 62 129Q95 147 128 129Q138 122 132 112Q95 130 58 112Z" fill={FUR} {...ink} strokeWidth={1.8} />
        </g>

        <g transform="translate(95 86) scale(.96)">
          <g data-part="headM" {...initial.get('headM')}>
            <HeadFront outline />
            <HeadFront mood />
            {/* Щёки с мороза. */}
            <ellipse cx={-33} cy={9} rx={5.6} ry={4} fill={C.blush} fillOpacity={0.6} />
            <ellipse cx={33} cy={9} rx={5.6} ry={4} fill={C.blush} fillOpacity={0.6} />

            {/* Борода: рамкой вокруг рта, сам рот открыт — им мопс и говорит. */}
            <path
              d="M-41 8C-48 15-48 24-42 31C-47 38-44 48-36 52C-37 61-28 70-19 70C-15 80-5 84 0 81C5 84 15 80 19 70C28 70 37 61 36 52C44 48 47 38 42 31C48 24 48 15 41 8C39 21 31 31 17 33.4Q0 37-17 33.4C-31 31-39 21-41 8Z"
              fill={FUR}
              {...ink}
              strokeWidth={2}
            />
            <path d="M-34 30Q-33 41-26 48M-22 40Q-20 53-11 61M0 43V69M22 40Q20 53 11 61M34 30Q33 41 26 48M-9 45Q-9 55-4 63M9 45Q9 55 4 63" stroke={FROST} strokeWidth={2} fill="none" strokeLinecap="round" />
            {/* Усы: от носа в стороны, выше рта. */}
            <path d="M-3 18.8C-8 14.4-18 14.4-28 24C-25 24.2-23.6 25-22.6 26.8C-15 26.6-7 24.6-3 21Z" fill={FUR} {...ink} strokeWidth={1.6} />
            <path d="M3 18.8C8 14.4 18 14.4 28 24C25 24.2 23.6 25 22.6 26.8C15 26.6 7 24.6 3 21Z" fill={FUR} {...ink} strokeWidth={1.6} />

            {/* Уши: шапка прижала их вниз, торчат из-под опушки по бокам. */}
            <path d="M30-31C41-33 52-25 54-12C55-3 49 2 44-2C39-9 34-18 30-31Z" fill={C.mask} {...ink} />
            <path d="M-30-31C-41-33-52-25-54-12C-55-3-49 2-44-2C-39-9-34-18-30-31Z" fill={C.mask} {...ink} />
            <path d="M38-25Q46-21 48.6-10M-38-25Q-46-21-48.6-10" stroke={C.skin} strokeOpacity={0.32} strokeWidth={1.6} fill="none" strokeLinecap="round" />

            {/* Шапка: купол, снежинка, опушка. */}
            <path d="M-34-37C-36-61-20-77 0-77C20-77 36-61 34-37Q0-49-34-37Z" fill={COAT} {...ink} />
            <path d="M-34-37C-36-61-20-77 0-77C-14-69-22-57-22-40.4Q-28-39-34-37Z" fill={FOLD} fillOpacity={0.5} />
            <Star x={0} y={-61} r={8.4} width={1.8} />
            <path d="M-41-31Q-45-39-37-44Q0-59 37-44Q45-39 41-31Q38-23.6 30-26.2Q0-37-30-26.2Q-38-23.6-41-31Z" fill={FUR} {...ink} strokeWidth={2} />
            <path d="M-32-36Q-28-32.6-24-36M-14-40.4Q-10-37-6-40.4M6-40.4Q10-37 14-40.4M24-36Q28-32.6 32-36" stroke={FROST} strokeWidth={1.8} fill="none" strokeLinecap="round" />
            <circle cx={0} cy={-79} r={6.4} fill={FUR} {...ink} strokeWidth={1.8} />
          </g>
        </g>
      </svg>
    </Initial.Provider>
  );
}
