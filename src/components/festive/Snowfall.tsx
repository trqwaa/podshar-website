'use client';

import { useEffect, useState } from 'react';

import css from './festive.module.css';
import { useSnow } from './snow-pref';

/**
 * Снег над всем сайтом. Снежинки появляются только в браузере: в HTML с
 * сервера их нет, поэтому они случайные, а гидратация не расходится. Дальше
 * всё делает CSS — ни одного кадра на React.
 *
 * Без framer-motion: снег идёт и на странице входа, а она живёт без него.
 * Просили меньше движения — снега нет; выключил снеговик — тоже.
 */
type Flake = { x: number; size: number; o: number; t: number; d: number; s: number; a: number; star: boolean };

const between = (a: number, b: number) => a + Math.random() * (b - a);

function fall(): Flake[] {
  // Плотность по ширине: на телефоне снежинок вдвое меньше.
  const count = Math.round(Math.min(54, Math.max(20, window.innerWidth / 24)));
  return Array.from({ length: count }, () => {
    const star = Math.random() < 0.38;
    const size = star ? between(9, 17) : between(3, 6.5);
    // Крупные — ближе, поэтому быстрее и плотнее: так у снега есть глубина.
    const near = star ? (size - 9) / 8 : (size - 3) / 3.5;
    const t = between(19, 24) - near * 9;
    return { x: Math.random() * 100, size, o: 0.45 + near * 0.45, t, d: -Math.random() * t, s: between(2.6, 5), a: between(8, 26), star };
  });
}

export function Snowfall() {
  const on = useSnow();
  return on ? <Flakes className={css.snow} /> : null;
}

/** Сами снежинки: на весь экран или внутри окна итогов (`className` решает где). */
export function Flakes({ className }: { className: string }) {
  const [flakes, setFlakes] = useState<Flake[]>([]);

  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setFlakes(calm.matches ? [] : fall());
    apply();
    calm.addEventListener('change', apply);
    return () => calm.removeEventListener('change', apply);
  }, []);

  if (flakes.length === 0) return null;
  return (
    <div aria-hidden="true" className={className}>
      {flakes.map((f, i) => (
        <span
          key={i}
          className={css.flake}
          style={
            {
              '--x': `${f.x}%`,
              '--o': f.o,
              '--t': `${f.t}s`,
              '--d': `${f.d}s`,
              '--s': `${f.s}s`,
              '--a': `${f.a}px`
            } as React.CSSProperties
          }
        >
          <span className={css.drift}>
            {f.star ? (
              <svg viewBox="-12 -12 24 24" width={f.size} height={f.size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round">
                {[0, 60, 120].map((turn) => (
                  <path key={turn} transform={`rotate(${turn})`} d="M0-10.5V10.5M-3.2-9L0-6L3.2-9M-3.2 9L0 6L3.2 9" />
                ))}
              </svg>
            ) : (
              <span className="block rounded-full bg-current" style={{ width: f.size, height: f.size }} />
            )}
          </span>
        </span>
      ))}
    </div>
  );
}
