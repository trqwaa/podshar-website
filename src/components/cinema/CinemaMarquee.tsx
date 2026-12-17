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
export function CinemaLockup({ title, big = false }: { title: string; big?: boolean }) {
  const [head, ...rest] = title.split(' ');
  return (
    <span className="flex min-w-0 flex-col items-center text-curtain-gold">
      <span
        className={`${marquee.className} block whitespace-nowrap lowercase leading-[0.95] ${big ? 'text-[clamp(3.2rem,15vw,9rem)]' : 'text-[clamp(2.5rem,11vw,4.75rem)]'}`}
      >
        {head}
      </span>
      {rest.length ? (
        <span className={`flex w-full items-center gap-2 ${big ? 'mt-2 sm:mt-3' : 'mt-1'}`}>
          <span aria-hidden="true" className="h-[2px] flex-1 bg-curtain-gold/70" />
          <span aria-hidden="true" className={big ? 'text-xl' : 'text-sm'}>
            ★
          </span>
          <span className={`${deco.className} whitespace-nowrap lowercase tracking-[0.42em] ${big ? 'text-[clamp(1.2rem,4.5vw,2.4rem)]' : 'text-[clamp(0.95rem,3.4vw,1.4rem)]'}`}>
            {rest.join(' ')}
          </span>
          <span aria-hidden="true" className={big ? 'text-xl' : 'text-sm'}>
            ★
          </span>
          <span aria-hidden="true" className="h-[2px] flex-1 bg-curtain-gold/70" />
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
