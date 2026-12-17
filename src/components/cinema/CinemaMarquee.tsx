import { deco, marquee } from './fonts';

/**
 * Вывеска «podshar cinema» — как над входом старого кинотеатра: бархат,
 * золото, лучи ар-деко из-под букв и бегущие лампочки по краю. Одна и та же
 * в шапке раздела и на занавесе (NellleT, 17 декабря 2026: «прям
 * величественной, ебанутый шрифт и декорации для надписи»).
 *
 * Название — из каталога (`cinema.title`): первое слово крупно шрифтом
 * вывески, остальное — вразрядку между золотыми линиями со звёздами. Цвета —
 * токены занавеса, лампочки — `--halo`; тени нет, «горит» — заливкой.
 * Лампочки мигают CSS-ом (`marquee-bulbs` в globals.css), общее правило
 * `prefers-reduced-motion` их гасит.
 */
export function CinemaLockup({ title, size = 'header', sign = false }: { title: string; size?: 'header' | 'curtain'; sign?: boolean }) {
  const [head, ...rest] = title.split(' ');
  // Всё внутри — в em от одного размера: вывеска масштабируется целиком, и
  // надпись с занавеса ложится ровно на надпись в шапке (`Curtain`).
  return (
    <span
      data-cinema-sign={sign ? '' : undefined}
      className="inline-flex flex-col items-center text-curtain-gold"
      style={{ fontSize: size === 'curtain' ? 'clamp(4rem, 19vw, 10rem)' : 'clamp(3.4rem, 15vw, 7rem)' }}
    >
      <span className={`${marquee.className} block whitespace-nowrap lowercase leading-[0.95]`}>{head}</span>
      {rest.length ? (
        <span className="mt-[0.06em] flex w-full items-center gap-[0.1em]">
          <span aria-hidden="true" className="h-[0.03em] min-h-[2px] flex-1 bg-curtain-gold/70" />
          <span aria-hidden="true" className="text-[0.2em] leading-none">
            ★
          </span>
          <span className={`${deco.className} whitespace-nowrap pl-[0.42em] text-[0.3em] lowercase leading-none tracking-[0.42em]`}>{rest.join(' ')}</span>
          <span aria-hidden="true" className="text-[0.2em] leading-none">
            ★
          </span>
          <span aria-hidden="true" className="h-[0.03em] min-h-[2px] flex-1 bg-curtain-gold/70" />
        </span>
      ) : null}
    </span>
  );
}

/** Лучи из-под букв и лампочки по верху и низу — подложка вывески. */
export function MarqueeDecor() {
  return (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'repeating-conic-gradient(from -90deg at 50% 118%, rgb(var(--curtain-gold) / 0.13) 0deg 3.5deg, transparent 3.5deg 9deg), radial-gradient(ellipse at 50% 120%, rgb(var(--curtain) / 0.9) 0%, transparent 70%)'
        }}
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-3 top-1.5 h-2.5">
        <span className="marquee-bulbs absolute inset-0" />
        <span className="marquee-bulbs marquee-bulbs--off absolute inset-0" />
      </span>
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-3 bottom-1.5 h-2.5">
        <span className="marquee-bulbs absolute inset-0" />
        <span className="marquee-bulbs marquee-bulbs--off absolute inset-0" />
      </span>
    </>
  );
}
