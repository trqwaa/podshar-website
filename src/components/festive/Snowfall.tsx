'use client';

import css from './festive.module.css';
import { useSnow } from './snow-pref';

/**
 * Снег над всем сайтом — три слоя узора: каждый за цикл едет вниз ровно на
 * свою плитку (`sky-fall`) и качается из стороны в сторону (`sky-sway`). Приём
 * и кадры те же, что у снега в айсберге (`PultScene.tsx`, `globals.css`):
 * двигаются три слоя, а не полсотни снежинок, и React не тратит на них ни кадра.
 *
 * Узор — маска, а краска под ней — токен (`--snow` в `festive.module.css`).
 * Ближний слой крупнее, быстрее и плотнее дальнего — отсюда глубина. Плитки
 * широкие и разные: на узких хлопья складывались в ровные ряды.
 *
 * Без framer-motion: снег идёт и на странице входа, а она живёт без него.
 * Просили меньше движения — слоёв не видно вовсе (там же, в стилях).
 */
type Mark = [x: number, y: number, r: number, /** Есть поворот — снежинка, нет — точка. */ turn?: number];

const STAR = 'M0-10.5V10.5M-3.2-9L0-6L3.2-9M-3.2 9L0 6L3.2 9';

const LAYERS: { w: number; h: number; seconds: number; opacity: number; sway: number; marks: Mark[] }[] = [
  { w: 1130, h: 710, seconds: 12.5, opacity: 0.92, sway: 3.4, marks: [[511, 397, 8.4, 13], [1044, 331, 8.1, 4], [209, 363, 7.1, 28], [712, 563, 7.1, 2], [1110, 685, 7.0, 23], [327, 50, 7.7, 8], [694, 199, 6.8, 8]] },
  { w: 830, h: 560, seconds: 15, opacity: 0.7, sway: 4.6, marks: [[739, 549, 4.8, 13], [545, 387, 2.9], [485, 79, 4.9, 33], [759, 197, 2.6], [317, 326, 4.8, 53], [141, 507, 2.9], [263, 76, 5.3, 20], [140, 252, 2.3]] },
  { w: 570, h: 410, seconds: 17, opacity: 0.55, sway: 5.8, marks: [[18, 358, 1.7], [325, 127, 1.9], [451, 8, 1.9], [77, 186, 2.0], [135, 58, 1.6], [254, 258, 1.8], [373, 331, 1.4], [519, 154, 1.8]] }
];

const masks = LAYERS.map(({ w, h, marks }) => {
  const shapes = marks.map(([x, y, r, turn]) =>
    turn === undefined
      ? `<circle cx='${x}' cy='${y}' r='${r}'/>`
      : `<g transform='translate(${x} ${y}) rotate(${turn}) scale(${(r / 10.5).toFixed(2)})' fill='none' stroke='black' stroke-width='1.9' stroke-linecap='round'>` +
        [0, 60, 120].map((ray) => `<path transform='rotate(${ray})' d='${STAR}'/>`).join('') +
        '</g>'
  );
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${shapes.join('')}</svg>`)}")`;
});

export function Snowfall() {
  // На сервере неизвестно, выключен ли снег: появляется он уже в браузере.
  return useSnow() ? <Flakes className={css.snow} /> : null;
}

/** Сами слои: на весь экран или внутри окна итогов (`className` решает где). */
export function Flakes({ className }: { className: string }) {
  return (
    <div aria-hidden="true" className={className}>
      {LAYERS.map((layer, k) => (
        <div
          key={k}
          className="absolute -inset-x-2 bottom-0"
          style={
            {
              top: -layer.h,
              opacity: layer.opacity,
              '--tile': `${layer.h}px`,
              animation: `sky-fall ${layer.seconds}s linear infinite`
            } as React.CSSProperties
          }
        >
          <div
            className={`absolute inset-0 ${css.flakes}`}
            style={{
              maskImage: masks[k],
              WebkitMaskImage: masks[k],
              maskSize: `${layer.w}px ${layer.h}px`,
              WebkitMaskSize: `${layer.w}px ${layer.h}px`,
              animation: `sky-sway ${layer.sway}s ease-in-out infinite alternate`
            }}
          />
        </div>
      ))}
    </div>
  );
}
